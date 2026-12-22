import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "./client";
import { createMonitorStore } from "./monitor-store";
import {
  getDailyCounts,
  getPublicStatusPage,
  getResponseSeries,
  getUptimeStats,
  listIncidents,
} from "./queries";
import { checks, maintenanceWindows, monitors, statusPageMonitors, statusPages } from "./schema";
import { hasDatabase, setupTestDatabase } from "./test/setup-db";

const HOUR = 3600_000;

describe.skipIf(!hasDatabase)("database queries (integration)", () => {
  let db: Database;
  let userId: string;
  let cleanup: () => Promise<void>;
  let monitorId: string;
  let slug: string;

  beforeAll(async () => {
    const setup = await setupTestDatabase();
    db = setup.db;
    userId = setup.userId;
    cleanup = setup.cleanup;

    const [monitor] = await db
      .insert(monitors)
      .values({ userId, name: "API", type: "http", url: "https://api.example.com" })
      .returning();
    monitorId = monitor!.id;

    const now = Date.now();
    // 10 checks in the last 24h (1 down), 10 more between 2 and 6 days ago (all down).
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => ({
        monitorId,
        status: (i === 0 ? "down" : "up") as "up" | "down",
        responseTimeMs: 100 + i * 10,
        checkedAt: new Date(now - (i + 1) * HOUR),
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        monitorId,
        status: "down" as const,
        responseTimeMs: 5000,
        checkedAt: new Date(now - (48 + i * 10) * HOUR),
      })),
    ];
    await db.insert(checks).values(rows);

    slug = `test-${monitorId.slice(0, 8)}`;
    const [page] = await db
      .insert(statusPages)
      .values({ userId, slug, title: "Test status" })
      .returning();
    await db.insert(statusPageMonitors).values({ statusPageId: page!.id, monitorId });
    await db.insert(maintenanceWindows).values({
      statusPageId: page!.id,
      title: "Upgrade",
      startsAt: new Date(now + 24 * HOUR),
      endsAt: new Date(now + 25 * HOUR),
    });
  });

  afterAll(async () => {
    await cleanup?.();
  });

  it("computes uptime over 24h, 7d and 30d", async () => {
    const [stats] = await getUptimeStats(db, [monitorId]);
    expect(stats!.uptime24h).toBeCloseTo(0.9);
    expect(stats!.uptime7d).toBeCloseTo(9 / 20);
    expect(stats!.uptime30d).toBeCloseTo(9 / 20);
    // Average of successful checks only: 110..190.
    expect(stats!.avgResponse24h).toBe(150);
  });

  it("returns null stats for monitors without checks", async () => {
    const [stats] = await getUptimeStats(db, ["00000000-0000-4000-8000-000000000000"]);
    expect(stats).toMatchObject({ uptime24h: null, avgResponse24h: null });
  });

  it("buckets the response time series", async () => {
    const series = await getResponseSeries(db, monitorId, "24h");
    expect(series.length).toBeGreaterThan(0);
    expect(series.every((p) => p.time instanceof Date)).toBe(true);
    const sorted = [...series].sort((a, b) => a.time.getTime() - b.time.getTime());
    expect(series).toEqual(sorted);
  });

  it("counts checks per UTC day", async () => {
    const daily = await getDailyCounts(db, [monitorId], 90);
    const counts = daily.get(monitorId)!;
    expect(counts.reduce((sum, d) => sum + d.total, 0)).toBe(20);
    expect(counts.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))).toBe(true);
  });

  it("opens one incident per monitor and resolves it", async () => {
    const store = createMonitorStore(db);
    const opened = await store.openIncident(monitorId, "Timed out", new Date());
    expect(opened).toBeDefined();
    // A second worker racing to open the same incident gets nothing back.
    expect(await store.openIncident(monitorId, "Timed out", new Date())).toBeUndefined();
    expect((await store.getOpenIncident(monitorId))?.id).toBe(opened!.id);
    expect(await store.countOpenIncidents()).toBeGreaterThanOrEqual(1);

    const resolved = await store.resolveIncident(opened!.id, new Date());
    expect(resolved?.resolvedAt).toBeInstanceOf(Date);
    expect(await store.resolveIncident(opened!.id, new Date())).toBeUndefined();
    expect(await store.getOpenIncident(monitorId)).toBeUndefined();

    const list = await listIncidents(db, { userId });
    expect(list[0]).toMatchObject({ monitorName: "API", cause: "Timed out" });
  });

  it("records checks and updates the monitor", async () => {
    const store = createMonitorStore(db);
    const at = new Date();
    await store.recordCheck(
      monitorId,
      { status: "up", responseTimeMs: 42, statusCode: 200, attempts: 1 },
      at,
    );
    const monitor = await store.getMonitor(monitorId);
    expect(monitor).toMatchObject({ status: "up", lastResponseTimeMs: 42 });
  });

  it("loads a public status page", async () => {
    const page = await getPublicStatusPage(db, slug);
    expect(page?.page.title).toBe("Test status");
    expect(page?.monitors.map((m) => m.name)).toEqual(["API"]);
    expect(page?.maintenance).toHaveLength(1);
    expect(page?.daily.get(monitorId)?.length).toBeGreaterThan(0);
    expect(await getPublicStatusPage(db, "does-not-exist")).toBeNull();
  });
});
