import type { DailyCount } from "@pulse/core";
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "./client";
import {
  checks,
  incidents,
  maintenanceWindows,
  monitors,
  statusPageMonitors,
  statusPages,
  type Monitor,
} from "./schema";

export interface UptimeStats {
  monitorId: string;
  uptime24h: number | null;
  uptime7d: number | null;
  uptime30d: number | null;
  avgResponse24h: number | null;
}

function ratio(up: number, total: number): number | null {
  return total > 0 ? up / total : null;
}

/** Uptime over 24h, 7d and 30d plus the 24h average response time, in one pass. */
export async function getUptimeStats(db: Database, monitorIds: string[]): Promise<UptimeStats[]> {
  if (monitorIds.length === 0) return [];
  const rows = await db
    .select({
      monitorId: checks.monitorId,
      up24: sql<number>`count(*) filter (where ${checks.status} = 'up' and ${checks.checkedAt} > now() - interval '24 hours')::int`,
      total24: sql<number>`count(*) filter (where ${checks.checkedAt} > now() - interval '24 hours')::int`,
      up7: sql<number>`count(*) filter (where ${checks.status} = 'up' and ${checks.checkedAt} > now() - interval '7 days')::int`,
      total7: sql<number>`count(*) filter (where ${checks.checkedAt} > now() - interval '7 days')::int`,
      up30: sql<number>`count(*) filter (where ${checks.status} = 'up')::int`,
      total30: sql<number>`count(*)::int`,
      avg24: sql<
        number | null
      >`round(avg(${checks.responseTimeMs}) filter (where ${checks.status} = 'up' and ${checks.checkedAt} > now() - interval '24 hours'))::int`,
    })
    .from(checks)
    .where(
      and(
        inArray(checks.monitorId, monitorIds),
        gte(checks.checkedAt, sql`now() - interval '30 days'`),
      ),
    )
    .groupBy(checks.monitorId);

  const byId = new Map(rows.map((r) => [r.monitorId, r]));
  return monitorIds.map((monitorId) => {
    const r = byId.get(monitorId);
    return {
      monitorId,
      uptime24h: r ? ratio(r.up24, r.total24) : null,
      uptime7d: r ? ratio(r.up7, r.total7) : null,
      uptime30d: r ? ratio(r.up30, r.total30) : null,
      avgResponse24h: r?.avg24 ?? null,
    };
  });
}

export const SERIES_RANGES = {
  "24h": { interval: "24 hours", bucket: "15 minutes" },
  "7d": { interval: "7 days", bucket: "2 hours" },
  "30d": { interval: "30 days", bucket: "6 hours" },
} as const;
export type SeriesRange = keyof typeof SERIES_RANGES;

export interface SeriesPoint {
  time: Date;
  avg: number | null;
  p95: number | null;
  uptime: number | null;
}

/** Response time (average and p95 of successful checks) bucketed over a range. */
export async function getResponseSeries(
  db: Database,
  monitorId: string,
  range: SeriesRange,
): Promise<SeriesPoint[]> {
  const { interval, bucket } = SERIES_RANGES[range];
  const bucketExpr = sql`date_bin(${sql.raw(`interval '${bucket}'`)}, ${checks.checkedAt}, timestamptz '2000-01-01')`;
  const rows = await db
    .select({
      time: sql<Date>`${bucketExpr}`.mapWith((v: string | Date) => new Date(v)),
      avg: sql<
        number | null
      >`round(avg(${checks.responseTimeMs}) filter (where ${checks.status} = 'up'))::int`,
      p95: sql<
        number | null
      >`round(percentile_cont(0.95) within group (order by ${checks.responseTimeMs}) filter (where ${checks.status} = 'up'))::int`,
      up: sql<number>`count(*) filter (where ${checks.status} = 'up')::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(checks)
    .where(
      and(
        eq(checks.monitorId, monitorId),
        gte(checks.checkedAt, sql`now() - ${sql.raw(`interval '${interval}'`)}`),
      ),
    )
    .groupBy(bucketExpr)
    .orderBy(bucketExpr);

  return rows.map((r) => ({ time: r.time, avg: r.avg, p95: r.p95, uptime: ratio(r.up, r.total) }));
}

/** Up/total counts per monitor per UTC day, for the 90-day bars. */
export async function getDailyCounts(
  db: Database,
  monitorIds: string[],
  days = 90,
): Promise<Map<string, DailyCount[]>> {
  const result = new Map<string, DailyCount[]>(monitorIds.map((id) => [id, []]));
  if (monitorIds.length === 0) return result;
  const day = sql`to_char(${checks.checkedAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  const rows = await db
    .select({
      monitorId: checks.monitorId,
      date: sql<string>`${day}`,
      up: sql<number>`count(*) filter (where ${checks.status} = 'up')::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(checks)
    .where(
      and(
        inArray(checks.monitorId, monitorIds),
        gte(
          checks.checkedAt,
          sql`date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' - make_interval(days => ${days - 1})`,
        ),
      ),
    )
    .groupBy(checks.monitorId, day)
    .orderBy(day);

  for (const row of rows) {
    result.get(row.monitorId)?.push({ date: row.date, up: row.up, total: row.total });
  }
  return result;
}

export function getRecentChecks(db: Database, monitorId: string, limit = 20) {
  return db
    .select()
    .from(checks)
    .where(eq(checks.monitorId, monitorId))
    .orderBy(desc(checks.checkedAt))
    .limit(limit);
}

export interface IncidentWithMonitor {
  id: string;
  monitorId: string;
  monitorName: string;
  cause: string;
  startedAt: Date;
  resolvedAt: Date | null;
}

export function listIncidents(
  db: Database,
  filter: { userId?: string; monitorIds?: string[]; since?: Date; limit?: number },
): Promise<IncidentWithMonitor[]> {
  const conditions = [];
  if (filter.userId) conditions.push(eq(monitors.userId, filter.userId));
  if (filter.monitorIds) {
    if (filter.monitorIds.length === 0) return Promise.resolve([]);
    conditions.push(inArray(incidents.monitorId, filter.monitorIds));
  }
  if (filter.since) {
    conditions.push(or(gte(incidents.startedAt, filter.since), isNull(incidents.resolvedAt)));
  }
  return db
    .select({
      id: incidents.id,
      monitorId: incidents.monitorId,
      monitorName: monitors.name,
      cause: incidents.cause,
      startedAt: incidents.startedAt,
      resolvedAt: incidents.resolvedAt,
    })
    .from(incidents)
    .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
    .where(and(...conditions))
    .orderBy(desc(incidents.startedAt))
    .limit(filter.limit ?? 100);
}

export interface PublicStatusPage {
  page: { id: string; slug: string; title: string; description: string | null };
  monitors: Pick<Monitor, "id" | "name" | "type" | "status" | "lastCheckedAt">[];
  daily: Map<string, DailyCount[]>;
  maintenance: {
    id: string;
    title: string;
    description: string | null;
    startsAt: Date;
    endsAt: Date;
  }[];
  incidents: IncidentWithMonitor[];
}

/** Everything a public status page needs, or null when the slug does not exist. */
export async function getPublicStatusPage(
  db: Database,
  slug: string,
  now: Date = new Date(),
): Promise<PublicStatusPage | null> {
  const page = await db.query.statusPages.findFirst({
    where: eq(statusPages.slug, slug),
    columns: { id: true, slug: true, title: true, description: true },
  });
  if (!page) return null;

  const pageMonitors = await db
    .select({
      id: monitors.id,
      name: monitors.name,
      type: monitors.type,
      status: monitors.status,
      lastCheckedAt: monitors.lastCheckedAt,
    })
    .from(statusPageMonitors)
    .innerJoin(monitors, eq(monitors.id, statusPageMonitors.monitorId))
    .where(eq(statusPageMonitors.statusPageId, page.id))
    .orderBy(asc(statusPageMonitors.position), asc(monitors.name));

  const monitorIds = pageMonitors.map((m) => m.id);
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 3600 * 1000);

  const [daily, maintenance, recentIncidents] = await Promise.all([
    getDailyCounts(db, monitorIds, 90),
    db
      .select({
        id: maintenanceWindows.id,
        title: maintenanceWindows.title,
        description: maintenanceWindows.description,
        startsAt: maintenanceWindows.startsAt,
        endsAt: maintenanceWindows.endsAt,
      })
      .from(maintenanceWindows)
      .where(
        and(
          eq(maintenanceWindows.statusPageId, page.id),
          gte(maintenanceWindows.endsAt, ninetyDaysAgo),
        ),
      )
      .orderBy(asc(maintenanceWindows.startsAt)),
    listIncidents(db, {
      monitorIds,
      since: new Date(now.getTime() - 14 * 24 * 3600 * 1000),
      limit: 20,
    }),
  ]);

  return { page, monitors: pageMonitors, daily, maintenance, incidents: recentIncidents };
}

/** Removes checks older than the retention period, in batches. Returns rows deleted. */
export async function pruneChecks(db: Database, retentionDays: number): Promise<number> {
  const result = await db
    .delete(checks)
    .where(lt(checks.checkedAt, sql`now() - make_interval(days => ${retentionDays})`))
    .returning({ id: checks.id });
  return result.length;
}
