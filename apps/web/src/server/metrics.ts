import { getDb, incidents, monitors } from "@pulse/db";
import { count, isNull } from "drizzle-orm";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

interface WebMetrics {
  registry: Registry;
  trpcCalls: Counter<"path" | "type" | "code">;
  trpcDuration: Histogram<"path" | "type">;
}

function createMetrics(): WebMetrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, prefix: "pulse_web_" });

  const trpcCalls = new Counter({
    name: "pulse_trpc_requests_total",
    help: "tRPC procedure calls by path, type and result code",
    labelNames: ["path", "type", "code"] as const,
    registers: [registry],
  });
  const trpcDuration = new Histogram({
    name: "pulse_trpc_duration_seconds",
    help: "tRPC procedure duration, in seconds",
    labelNames: ["path", "type"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [registry],
  });

  new Gauge({
    name: "pulse_monitors",
    help: "Monitors by current status",
    labelNames: ["status"] as const,
    registers: [registry],
    async collect() {
      const rows = await getDb()
        .select({ status: monitors.status, value: count() })
        .from(monitors)
        .groupBy(monitors.status);
      this.reset();
      for (const row of rows) this.set({ status: row.status }, row.value);
    },
  });
  new Gauge({
    name: "pulse_web_open_incidents",
    help: "Open incidents, as seen by the web app",
    registers: [registry],
    async collect() {
      const [row] = await getDb()
        .select({ value: count() })
        .from(incidents)
        .where(isNull(incidents.resolvedAt));
      this.set(row?.value ?? 0);
    },
  });

  return { registry, trpcCalls, trpcDuration };
}

const globalForMetrics = globalThis as unknown as { pulseWebMetrics?: WebMetrics };

export function webMetrics(): WebMetrics {
  globalForMetrics.pulseWebMetrics ??= createMetrics();
  return globalForMetrics.pulseWebMetrics;
}

export function observeTrpcCall(path: string, type: string, code: string, seconds: number) {
  const metrics = webMetrics();
  metrics.trpcCalls.inc({ path, type, code });
  metrics.trpcDuration.observe({ path, type }, seconds);
}
