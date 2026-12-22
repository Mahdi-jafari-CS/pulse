import type { AlertEvent } from "@pulse/core";
import { Queue, type ConnectionOptions, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";

export const CHECK_QUEUE = "pulse-checks";
export const ALERT_QUEUE = "pulse-alerts";

export interface CheckJobData {
  monitorId: string;
  /** Set when a user pressed "Check now". */
  manual?: boolean;
}

export interface AlertJobData {
  channelId: string;
  event: AlertEvent;
  monitorId: string;
  incidentId?: string;
}

export interface QueueOptions {
  /** Redis key prefix; lets tests and several environments share one Redis. */
  prefix?: string;
}

/** BullMQ requires `maxRetriesPerRequest: null` on connections used by workers. */
export function createRedis(url: string = requireRedisUrl()): Redis {
  return new Redis(url, { maxRetriesPerRequest: null, enableReadyCheck: true });
}

export function requireRedisUrl(): string {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL is not set");
  return url;
}

const checkJobOptions: JobsOptions = {
  // Checks retry internally; a failed job means the worker crashed mid-check.
  attempts: 2,
  removeOnComplete: { count: 200 },
  removeOnFail: { count: 1000 },
};

const alertJobOptions: JobsOptions = {
  // Webhooks and SMTP servers fail transiently: retry with exponential backoff.
  attempts: 6,
  backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: { count: 500 },
  removeOnFail: { count: 2000 },
};

export interface PulseQueues {
  checks: Queue<CheckJobData>;
  alerts: Queue<AlertJobData>;
  close: () => Promise<void>;
}

export function createQueues(
  connection: ConnectionOptions,
  options: QueueOptions = {},
): PulseQueues {
  const prefix = options.prefix ?? "pulse";
  const checks = new Queue<CheckJobData>(CHECK_QUEUE, {
    connection,
    prefix,
    defaultJobOptions: checkJobOptions,
  });
  const alerts = new Queue<AlertJobData>(ALERT_QUEUE, {
    connection,
    prefix,
    defaultJobOptions: alertJobOptions,
  });
  return {
    checks,
    alerts,
    close: async () => {
      await Promise.all([checks.close(), alerts.close()]);
    },
  };
}

export interface SchedulableMonitor {
  id: string;
  intervalSeconds: number;
  paused: boolean;
}

export const schedulerId = (monitorId: string) => `monitor:${monitorId}`;

/** Creates or updates the repeatable check job for a monitor (or removes it when paused). */
export async function scheduleMonitor(
  queue: Queue<CheckJobData>,
  monitor: SchedulableMonitor,
): Promise<void> {
  if (monitor.paused) {
    await unscheduleMonitor(queue, monitor.id);
    return;
  }
  await queue.upsertJobScheduler(
    schedulerId(monitor.id),
    { every: monitor.intervalSeconds * 1000 },
    { name: "check", data: { monitorId: monitor.id } },
  );
}

export async function unscheduleMonitor(queue: Queue<CheckJobData>, monitorId: string) {
  await queue.removeJobScheduler(schedulerId(monitorId));
}

/** Runs a check right away, outside the schedule. */
export async function enqueueCheckNow(queue: Queue<CheckJobData>, monitorId: string) {
  await queue.add("check", { monitorId, manual: true }, { priority: 1 });
}

/**
 * Makes the schedulers in Redis match the monitors in the database: upserts every
 * active monitor and removes schedulers for monitors that were deleted or paused.
 * Safe to run from several workers at once.
 */
export async function reconcileSchedules(
  queue: Queue<CheckJobData>,
  monitors: SchedulableMonitor[],
): Promise<{ scheduled: number; removed: number }> {
  const active = monitors.filter((m) => !m.paused);
  const wanted = new Set(active.map((m) => schedulerId(m.id)));
  const existing = await queue.getJobSchedulers(0, -1);
  const stale = existing.map((s) => s.key).filter((key) => !wanted.has(key));

  await Promise.all(stale.map((key) => queue.removeJobScheduler(key)));
  await Promise.all(active.map((m) => scheduleMonitor(queue, m)));
  return { scheduled: active.length, removed: stale.length };
}
