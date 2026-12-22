import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createWorkerMetrics, startMetricsServer } from "./metrics";

describe("worker metrics", () => {
  it("exposes check, incident and queue metrics", async () => {
    const metrics = createWorkerMetrics(
      {
        countOpenIncidents: async () => 2,
        queueCounts: async () => ({ "pulse-checks": { waiting: 3, active: 1 } }),
      },
      { defaultMetrics: false },
    );
    const monitor = { name: "API", type: "http" };
    metrics.observeCheck(monitor, { status: "up", responseTimeMs: 120, attempts: 1 });
    metrics.observeCheck(monitor, { status: "down", responseTimeMs: 5000, attempts: 3 });
    metrics.observeAlert("webhook", "sent");

    const text = await metrics.registry.metrics();
    expect(text).toContain('pulse_checks_total{monitor="API",type="http",status="up"} 1');
    expect(text).toContain('pulse_checks_total{monitor="API",type="http",status="down"} 1');
    expect(text).toContain(
      'pulse_check_duration_seconds_bucket{le="0.25",monitor="API",type="http",status="up"} 1',
    );
    expect(text).toContain('pulse_check_retries_total{monitor="API",type="http"} 2');
    expect(text).toContain('pulse_monitor_up{monitor="API",type="http"} 0');
    expect(text).toContain("pulse_open_incidents 2");
    expect(text).toContain('pulse_queue_jobs{queue="pulse-checks",state="waiting"} 3');
    expect(text).toContain('pulse_alerts_total{channel="webhook",result="sent"} 1');
  });

  it("serves /metrics and /healthz", async () => {
    const metrics = createWorkerMetrics(
      { countOpenIncidents: async () => 0 },
      { defaultMetrics: false },
    );
    let healthy = true;
    const server = await startMetricsServer(metrics.registry, 0, async () => healthy);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const res = await fetch(`${base}/metrics`);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("pulse_open_incidents 0");
      expect((await fetch(`${base}/healthz`)).status).toBe(200);
      healthy = false;
      expect((await fetch(`${base}/healthz`)).status).toBe(503);
      expect((await fetch(`${base}/nope`)).status).toBe(404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
