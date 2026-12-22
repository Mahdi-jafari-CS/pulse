import "server-only";
import {
  createQueues,
  createRedis,
  enqueueCheckNow,
  scheduleMonitor,
  unscheduleMonitor,
  type AlertJobData,
  type PulseQueues,
  type SchedulableMonitor,
} from "@pulse/queue";

/**
 * What the web app asks of the worker fleet. The tRPC routers depend on this
 * interface, so tests can swap in a recording fake instead of Redis.
 */
export interface Scheduler {
  schedule(monitor: SchedulableMonitor): Promise<void>;
  unschedule(monitorId: string): Promise<void>;
  checkNow(monitorId: string): Promise<void>;
  sendAlert(job: AlertJobData): Promise<void>;
}

const globalForQueues = globalThis as unknown as { pulseQueues?: PulseQueues };

function queues(): PulseQueues {
  globalForQueues.pulseQueues ??= createQueues(createRedis(), {
    prefix: process.env.QUEUE_PREFIX ?? "pulse",
  });
  return globalForQueues.pulseQueues;
}

export const bullScheduler: Scheduler = {
  schedule: (monitor) => scheduleMonitor(queues().checks, monitor),
  unschedule: (monitorId) => unscheduleMonitor(queues().checks, monitorId),
  checkNow: (monitorId) => enqueueCheckNow(queues().checks, monitorId),
  sendAlert: async (job) => {
    await queues().alerts.add(job.event, job);
  },
};
