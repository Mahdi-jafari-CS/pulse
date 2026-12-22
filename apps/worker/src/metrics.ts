import { createServer, type Server } from "node:http";
import type { CheckOutcome } from "@pulse/core";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export interface MonitorLabels {
  name: string;
  type: string;
}

export interface WorkerMetrics {
  registry: Registry;
  observeCheck(monitor: MonitorLabels, outcome: CheckOutcome): void;
  observeAlert(channelType: string, result: "sent" | "failed" | "skipped"): void;
  forgetMonitor(monitor: MonitorLabels): void;
}

export interface MetricsSources {
  countOpenIncidents: () => Promise<number>;
  queueCounts?: () => Promise<Record<string, Record<string, number>>>;
}

export function createWorkerMetrics(
  sources: MetricsSources,
  options: { defaultMetrics?: boolean } = {},
): WorkerMetrics {
  const registry = new Registry();
  if (options.defaultMetrics ?? true) {
    collectDefaultMetrics({ register: registry, prefix: "pulse_worker_" });
  }

  const duration = new Histogram({
    name: "pulse_check_duration_seconds",
    help: "Response time of monitor checks, in seconds",
    labelNames: ["monitor", "type", "status"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
    registers: [registry],
  });

  const checksTotal = new Counter({
    name: "pulse_checks_total",
    help: "Number of monitor checks run",
    labelNames: ["monitor", "type", "status"] as const,
    registers: [registry],
  });

  const retriesTotal = new Counter({
    name: "pulse_check_retries_total",
    help: "Number of check retries after a failed attempt",
    labelNames: ["monitor", "type"] as const,
    registers: [registry],
  });

  const monitorUp = new Gauge({
    name: "pulse_monitor_up",
    help: "1 when the last check of a monitor passed, 0 when it failed",
    labelNames: ["monitor", "type"] as const,
    registers: [registry],
  });

  const alertsTotal = new Counter({
    name: "pulse_alerts_total",
    help: "Alert deliveries by channel type and result",
    labelNames: ["channel", "result"] as const,
    registers: [registry],
  });

  new Gauge({
    name: "pulse_open_incidents",
    help: "Number of incidents that are currently open",
    registers: [registry],
    async collect() {
      this.set(await sources.countOpenIncidents());
    },
  });

  if (sources.queueCounts) {
    const queueCounts = sources.queueCounts;
    new Gauge({
      name: "pulse_queue_jobs",
      help: "Jobs in the BullMQ queues by state",
      labelNames: ["queue", "state"] as const,
      registers: [registry],
      async collect() {
        this.reset();
        for (const [queue, counts] of Object.entries(await queueCounts())) {
          for (const [state, value] of Object.entries(counts)) this.set({ queue, state }, value);
        }
      },
    });
  }

  return {
    registry,
    observeCheck(monitor, outcome) {
      const labels = { monitor: monitor.name, type: monitor.type, status: outcome.status };
      duration.observe(labels, outcome.responseTimeMs / 1000);
      checksTotal.inc(labels);
      if (outcome.attempts > 1) {
        retriesTotal.inc({ monitor: monitor.name, type: monitor.type }, outcome.attempts - 1);
      }
      monitorUp.set({ monitor: monitor.name, type: monitor.type }, outcome.status === "up" ? 1 : 0);
    },
    observeAlert(channel, result) {
      alertsTotal.inc({ channel, result });
    },
    forgetMonitor(monitor) {
      monitorUp.remove({ monitor: monitor.name, type: monitor.type });
    },
  };
}

/** Serves /metrics for Prometheus and /healthz for liveness and readiness probes. */
export function startMetricsServer(
  registry: Registry,
  port: number,
  healthCheck: () => Promise<boolean>,
): Promise<Server> {
  const server = createServer(async (req, res) => {
    try {
      if (req.url === "/metrics") {
        res.setHeader("content-type", registry.contentType);
        res.end(await registry.metrics());
        return;
      }
      if (req.url === "/healthz" || req.url === "/readyz") {
        const healthy = await healthCheck().catch(() => false);
        res.statusCode = healthy ? 200 : 503;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ status: healthy ? "ok" : "unavailable" }));
        return;
      }
      res.statusCode = 404;
      res.end();
    } catch (error) {
      res.statusCode = 500;
      res.end(error instanceof Error ? error.message : "error");
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
