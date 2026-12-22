import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createQueues,
  createRedis,
  enqueueCheckNow,
  reconcileSchedules,
  scheduleMonitor,
  schedulerId,
  unscheduleMonitor,
  type PulseQueues,
} from "./index";

describe("schedulerId", () => {
  it("namespaces monitor ids", () => {
    expect(schedulerId("abc")).toBe("monitor:abc");
  });
});

describe.skipIf(!process.env.REDIS_URL)("queue scheduling (integration)", () => {
  const redis = process.env.REDIS_URL ? createRedis() : undefined;
  let queues: PulseQueues;

  beforeAll(() => {
    queues = createQueues(redis!, { prefix: `pulse-test-${randomUUID()}` });
  });

  afterAll(async () => {
    await queues.checks.obliterate({ force: true });
    await queues.alerts.obliterate({ force: true });
    await queues.close();
    await redis!.quit();
  });

  const keys = async () => (await queues.checks.getJobSchedulers(0, -1)).map((s) => s.key).sort();

  it("creates, updates and removes a schedule", async () => {
    const id = randomUUID();
    await scheduleMonitor(queues.checks, { id, intervalSeconds: 60, paused: false });
    let [scheduler] = await queues.checks.getJobSchedulers(0, -1);
    expect(scheduler).toMatchObject({ key: schedulerId(id), every: 60000 });

    await scheduleMonitor(queues.checks, { id, intervalSeconds: 30, paused: false });
    [scheduler] = await queues.checks.getJobSchedulers(0, -1);
    expect(scheduler?.every).toBe(30000);

    await unscheduleMonitor(queues.checks, id);
    expect(await keys()).toEqual([]);
  });

  it("removes the schedule of a paused monitor", async () => {
    const id = randomUUID();
    await scheduleMonitor(queues.checks, { id, intervalSeconds: 60, paused: false });
    await scheduleMonitor(queues.checks, { id, intervalSeconds: 60, paused: true });
    expect(await keys()).toEqual([]);
  });

  it("reconciles schedules with the database", async () => {
    const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
    await scheduleMonitor(queues.checks, { id: a, intervalSeconds: 60, paused: false });
    await scheduleMonitor(queues.checks, { id: b, intervalSeconds: 60, paused: false });

    const result = await reconcileSchedules(queues.checks, [
      { id: a, intervalSeconds: 120, paused: false },
      { id: c, intervalSeconds: 60, paused: false },
      { id: randomUUID(), intervalSeconds: 60, paused: true },
    ]);
    expect(result).toEqual({ scheduled: 2, removed: 1 });
    expect(await keys()).toEqual([schedulerId(a), schedulerId(c)].sort());
  });

  it("enqueues a manual check with priority", async () => {
    await enqueueCheckNow(queues.checks, "m1");
    const jobs = await queues.checks.getJobs(["prioritized", "waiting"]);
    expect(jobs.some((j) => j.data.monitorId === "m1" && j.data.manual)).toBe(true);
  });
});
