import type { CheckOutcome } from "@pulse/core";
import type { AlertJobData } from "@pulse/queue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { silentLogger } from "./logger";
import { processCheck, type CheckDeps } from "./process-check";
import { FakeStore, makeChannel, makeMonitor } from "./test/fake-store";

const up: CheckOutcome = { status: "up", responseTimeMs: 120, statusCode: 200, attempts: 1 };
const down: CheckOutcome = {
  status: "down",
  responseTimeMs: 5000,
  error: "Timed out after 5000ms",
  attempts: 3,
};

describe("processCheck", () => {
  let store: FakeStore;
  let alerts: AlertJobData[];
  let next: CheckOutcome;
  let deps: CheckDeps;

  beforeEach(() => {
    store = new FakeStore();
    alerts = [];
    next = up;
    deps = {
      store,
      logger: silentLogger,
      runCheck: async () => next,
      enqueueAlerts: async (jobs) => {
        alerts.push(...jobs);
      },
      onMissingMonitor: vi.fn(async () => {}),
      metrics: { observeCheck: vi.fn() },
    };
  });

  it("records a passing check without touching incidents", async () => {
    const monitor = makeMonitor();
    store.monitors.set(monitor.id, monitor);

    const result = await processCheck({ monitorId: monitor.id }, deps);

    expect(result).toEqual({ status: "up", action: "none", incidentId: undefined, attempts: 1 });
    expect(store.checks).toHaveLength(1);
    expect(monitor.status).toBe("up");
    expect(deps.metrics?.observeCheck).toHaveBeenCalledWith(monitor, up);
    expect(store.incidents).toHaveLength(0);
  });

  it("opens an incident on failure and alerts every enabled channel", async () => {
    const monitor = makeMonitor();
    store.monitors.set(monitor.id, monitor);
    const hook = makeChannel();
    const email = makeChannel({ type: "email", target: "ops@example.com" });
    store.channels.push(
      hook,
      email,
      makeChannel({ enabled: false }),
      makeChannel({ userId: "other" }),
    );
    next = down;

    const result = await processCheck({ monitorId: monitor.id }, deps);

    expect(result).toMatchObject({ status: "down", action: "open", attempts: 3 });
    expect(store.incidents).toHaveLength(1);
    expect(store.incidents[0]?.cause).toBe("Timed out after 5000ms");
    expect(alerts.map((a) => a.channelId).sort()).toEqual([hook.id, email.id].sort());
    expect(alerts.every((a) => a.event === "incident.opened")).toBe(true);
  });

  it("does not open a second incident or alert again while still down", async () => {
    const monitor = makeMonitor();
    store.monitors.set(monitor.id, monitor);
    store.channels.push(makeChannel());
    next = down;

    await processCheck({ monitorId: monitor.id }, deps);
    const second = await processCheck({ monitorId: monitor.id }, deps);

    expect(second).toMatchObject({ action: "none" });
    expect(store.incidents).toHaveLength(1);
    expect(alerts).toHaveLength(1);
  });

  it("resolves the incident when the monitor recovers", async () => {
    const monitor = makeMonitor();
    store.monitors.set(monitor.id, monitor);
    store.channels.push(makeChannel());
    next = down;
    await processCheck({ monitorId: monitor.id }, deps);

    next = up;
    const at = new Date("2026-03-10T10:05:00Z");
    const result = await processCheck({ monitorId: monitor.id }, { ...deps, now: () => at });

    expect(result).toMatchObject({ status: "up", action: "resolve" });
    expect(store.incidents[0]?.resolvedAt).toEqual(at);
    expect(alerts.map((a) => a.event)).toEqual(["incident.opened", "incident.resolved"]);
  });

  it("skips alerts when another worker already opened the incident", async () => {
    const monitor = makeMonitor();
    store.monitors.set(monitor.id, monitor);
    store.channels.push(makeChannel());
    next = down;
    // Simulate the race: the incident appears between the read and the insert.
    await store.openIncident(monitor.id, "other worker", new Date());
    vi.spyOn(store, "getOpenIncident").mockResolvedValueOnce(undefined);

    const result = await processCheck({ monitorId: monitor.id }, deps);

    expect(result).toMatchObject({ action: "open", incidentId: undefined });
    expect(alerts).toHaveLength(0);
  });

  it("removes the schedule of a deleted monitor", async () => {
    const result = await processCheck({ monitorId: "gone" }, deps);
    expect(result).toEqual({ skipped: "missing" });
    expect(deps.onMissingMonitor).toHaveBeenCalledWith("gone");
  });

  it("skips paused monitors", async () => {
    const monitor = makeMonitor({ paused: true });
    store.monitors.set(monitor.id, monitor);
    const runCheck = vi.fn();
    expect(await processCheck({ monitorId: monitor.id }, { ...deps, runCheck })).toEqual({
      skipped: "paused",
    });
    expect(runCheck).not.toHaveBeenCalled();
  });
});
