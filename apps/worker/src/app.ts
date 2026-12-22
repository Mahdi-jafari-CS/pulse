import type { Server } from "node:http";
import { runCheck, withRetries } from "@pulse/core/checks";
import { createDatabase, createMonitorStore, pruneChecks } from "@pulse/db";
import {
  ALERT_QUEUE,
  CHECK_QUEUE,
  createQueues,
  createRedis,
  reconcileSchedules,
  unscheduleMonitor,
  type AlertJobData,
  type CheckJobData,
} from "@pulse/queue";
import { Worker, type Job } from "bullmq";
import { createTransports, deliverAlert } from "./alerts";
import type { Config } from "./config";
import type { Logger } from "./logger";
import { createWorkerMetrics, startMetricsServer } from "./metrics";
import { processCheck } from "./process-check";

const PRUNE_SCHEDULER = "maintenance:prune-checks";

export interface PulseWorker {
  /** Port the metrics server listens on (useful when METRICS_PORT is 0). */
  metricsPort: number;
  stop: () => Promise<void>;
}

export async function startWorker(config: Config, logger: Logger): Promise<PulseWorker> {
  const database = createDatabase(config.DATABASE_URL, {
    max: Math.min(config.CHECK_CONCURRENCY, 20),
  });
  const store = createMonitorStore(database.db);
  const redis = createRedis(config.REDIS_URL);
  const queues = createQueues(redis, { prefix: config.QUEUE_PREFIX });
  const transports = createTransports({ smtpUrl: config.SMTP_URL, smtpFrom: config.SMTP_FROM });

  // Fail fast (and clean up) when Postgres, Redis or the schema are not ready yet.
  try {
    await store.listMonitors();
    await redis.ping();
  } catch (error) {
    await queues.close().catch(() => {});
    redis.disconnect();
    await database.close().catch(() => {});
    throw error;
  }

  const metrics = createWorkerMetrics({
    countOpenIncidents: () => store.countOpenIncidents(),
    queueCounts: async () => ({
      [CHECK_QUEUE]: await queues.checks.getJobCounts(
        "waiting",
        "active",
        "delayed",
        "failed",
        "prioritized",
      ),
      [ALERT_QUEUE]: await queues.alerts.getJobCounts("waiting", "active", "delayed", "failed"),
    }),
  });

  // Make Redis match the database, so monitors created while no worker was running get scheduled.
  const reconciled = await reconcileSchedules(queues.checks, await store.listMonitors());
  logger.info("Schedules reconciled", reconciled);
  await queues.checks.upsertJobScheduler(
    PRUNE_SCHEDULER,
    { pattern: "17 3 * * *" },
    { name: "prune", data: { monitorId: "" } },
  );

  const checkWorker = new Worker<CheckJobData>(
    CHECK_QUEUE,
    async (job: Job<CheckJobData>) => {
      if (job.name === "prune") {
        const deleted = await pruneChecks(database.db, config.CHECK_RETENTION_DAYS);
        logger.info("Pruned old checks", { deleted, retentionDays: config.CHECK_RETENTION_DAYS });
        return { deleted };
      }
      return processCheck(job.data, {
        store,
        logger,
        metrics,
        runCheck: (monitor) =>
          withRetries(() => runCheck(monitor), {
            retries: monitor.retries,
            delayMs: config.RETRY_DELAY_MS,
          }),
        enqueueAlerts: async (jobs) => {
          await queues.alerts.addBulk(jobs.map((data) => ({ name: data.event, data })));
        },
        onMissingMonitor: (monitorId) => unscheduleMonitor(queues.checks, monitorId),
      });
    },
    { connection: redis, prefix: config.QUEUE_PREFIX, concurrency: config.CHECK_CONCURRENCY },
  );

  const alertWorker = new Worker<AlertJobData>(
    ALERT_QUEUE,
    async (job: Job<AlertJobData>) => {
      try {
        const result = await deliverAlert(job.data, {
          ...transports,
          store,
          publicUrl: config.PUBLIC_URL,
        });
        metrics.observeAlert(result.channelType ?? "unknown", result.result);
        if (result.result === "skipped")
          logger.info("Alert skipped", { ...job.data, reason: result.reason });
        return result;
      } catch (error) {
        metrics.observeAlert("unknown", "failed");
        logger.warn("Alert delivery failed, will retry", {
          ...job.data,
          attempt: job.attemptsMade + 1,
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
    { connection: redis, prefix: config.QUEUE_PREFIX, concurrency: config.ALERT_CONCURRENCY },
  );

  for (const worker of [checkWorker, alertWorker]) {
    worker.on("failed", (job, error) =>
      logger.error("Job failed", { queue: worker.name, jobId: job?.id, error: error.message }),
    );
    worker.on("error", (error) =>
      logger.error("Worker error", { queue: worker.name, error: error.message }),
    );
  }

  let server: Server | undefined;
  let metricsPort = config.METRICS_PORT;
  if (config.METRICS_PORT >= 0) {
    server = await startMetricsServer(metrics.registry, config.METRICS_PORT, async () => {
      await database.db.execute("select 1");
      return (await redis.ping()) === "PONG" && checkWorker.isRunning();
    });
    const address = server.address();
    if (address && typeof address === "object") metricsPort = address.port;
  }

  logger.info("Worker started", {
    checkConcurrency: config.CHECK_CONCURRENCY,
    alertConcurrency: config.ALERT_CONCURRENCY,
    metricsPort,
    smtp: Boolean(config.SMTP_URL),
  });

  return {
    metricsPort,
    async stop() {
      // Let in-flight checks finish before closing connections.
      await Promise.all([checkWorker.close(), alertWorker.close()]);
      await queues.close();
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
      await redis.quit();
      await database.close();
    },
  };
}
