import { buildDailyBars, monitorInputSchema, type MonitorInput } from "@pulse/core";
import { describeTarget } from "@pulse/core/checks";
import {
  getDailyCounts,
  getRecentChecks,
  getResponseSeries,
  getUptimeStats,
  incidents,
  listIncidents,
  monitors,
  SERIES_RANGES,
  type Database,
  type NewMonitor,
  type SeriesRange,
} from "@pulse/db";
import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { first } from "../first";
import { protectedProcedure, router } from "../trpc";

const idInput = z.object({ id: z.uuid() });
const rangeSchema = z.enum(Object.keys(SERIES_RANGES) as [SeriesRange, ...SeriesRange[]]);

/** Maps validated form input to columns, clearing the fields of the other monitor type. */
function toColumns(input: MonitorInput): Omit<NewMonitor, "userId"> {
  const common = {
    name: input.name,
    type: input.type,
    intervalSeconds: input.intervalSeconds,
    timeoutMs: input.timeoutMs,
    retries: input.retries,
    paused: input.paused,
  };
  if (input.type === "http") {
    return {
      ...common,
      url: input.url,
      method: input.method,
      expectedStatus: input.expectedStatus,
      keyword: input.keyword ?? null,
      host: null,
      port: null,
    };
  }
  return { ...common, host: input.host, port: input.port, url: null, keyword: null };
}

export async function findOwnedMonitor(db: Database, userId: string, id: string) {
  const monitor = await db.query.monitors.findFirst({
    where: and(eq(monitors.id, id), eq(monitors.userId, userId)),
  });
  if (!monitor) throw new TRPCError({ code: "NOT_FOUND", message: "Monitor not found" });
  return monitor;
}

export const monitorsRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(monitors)
      .where(eq(monitors.userId, ctx.userId))
      .orderBy(asc(monitors.name));
    const stats = new Map(
      (
        await getUptimeStats(
          ctx.db,
          rows.map((m) => m.id),
        )
      ).map((s) => [s.monitorId, s]),
    );
    return rows.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      target: describeTarget(m),
      status: m.status,
      paused: m.paused,
      intervalSeconds: m.intervalSeconds,
      lastCheckedAt: m.lastCheckedAt,
      lastResponseTimeMs: m.lastResponseTimeMs,
      ...stats.get(m.id),
    }));
  }),

  overview: protectedProcedure.query(async ({ ctx }) => {
    const statusRows = await ctx.db
      .select({ status: monitors.status, value: count() })
      .from(monitors)
      .where(eq(monitors.userId, ctx.userId))
      .groupBy(monitors.status);
    const byStatus = Object.fromEntries(statusRows.map((r) => [r.status, r.value]));
    const [open] = await ctx.db
      .select({ value: count() })
      .from(incidents)
      .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
      .where(and(eq(monitors.userId, ctx.userId), isNull(incidents.resolvedAt)));
    const ids = (
      await ctx.db.select({ id: monitors.id }).from(monitors).where(eq(monitors.userId, ctx.userId))
    ).map((r) => r.id);
    const stats = await getUptimeStats(ctx.db, ids);
    const withData = stats.filter((s) => s.uptime24h !== null);
    const responses = stats.filter((s) => s.avgResponse24h !== null);
    return {
      total: ids.length,
      up: byStatus.up ?? 0,
      down: byStatus.down ?? 0,
      paused: byStatus.paused ?? 0,
      pending: byStatus.pending ?? 0,
      openIncidents: open?.value ?? 0,
      uptime24h: withData.length
        ? withData.reduce((sum, s) => sum + (s.uptime24h ?? 0), 0) / withData.length
        : null,
      avgResponse24h: responses.length
        ? Math.round(
            responses.reduce((sum, s) => sum + (s.avgResponse24h ?? 0), 0) / responses.length,
          )
        : null,
    };
  }),

  byId: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const monitor = await findOwnedMonitor(ctx.db, ctx.userId, input.id);
    const stats = first(await getUptimeStats(ctx.db, [monitor.id]));
    return { ...monitor, target: describeTarget(monitor), stats };
  }),

  series: protectedProcedure
    .input(idInput.extend({ range: rangeSchema.default("24h") }))
    .query(async ({ ctx, input }) => {
      await findOwnedMonitor(ctx.db, ctx.userId, input.id);
      return getResponseSeries(ctx.db, input.id, input.range);
    }),

  checks: protectedProcedure
    .input(idInput.extend({ limit: z.number().int().min(1).max(100).default(20) }))
    .query(async ({ ctx, input }) => {
      await findOwnedMonitor(ctx.db, ctx.userId, input.id);
      return getRecentChecks(ctx.db, input.id, input.limit);
    }),

  incidents: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    await findOwnedMonitor(ctx.db, ctx.userId, input.id);
    return listIncidents(ctx.db, { monitorIds: [input.id], limit: 50 });
  }),

  daily: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    await findOwnedMonitor(ctx.db, ctx.userId, input.id);
    const counts = await getDailyCounts(ctx.db, [input.id], 90);
    return buildDailyBars(counts.get(input.id) ?? [], { days: 90 });
  }),

  create: protectedProcedure.input(monitorInputSchema).mutation(async ({ ctx, input }) => {
    const monitor = first(
      await ctx.db
        .insert(monitors)
        .values({
          ...toColumns(input),
          userId: ctx.userId,
          status: input.paused ? "paused" : "pending",
        })
        .returning(),
    );
    await ctx.scheduler.schedule(monitor);
    if (!monitor.paused) await ctx.scheduler.checkNow(monitor.id);
    return monitor;
  }),

  update: protectedProcedure
    .input(z.object({ id: z.uuid(), data: monitorInputSchema }))
    .mutation(async ({ ctx, input }) => {
      const existing = await findOwnedMonitor(ctx.db, ctx.userId, input.id);
      const columns = toColumns(input.data);
      const targetChanged =
        describeTarget({ ...existing }) !== describeTarget({ ...existing, ...columns }) ||
        existing.type !== columns.type;
      const monitor = first(
        await ctx.db
          .update(monitors)
          .set({
            ...columns,
            status: columns.paused
              ? "paused"
              : targetChanged || existing.paused
                ? "pending"
                : existing.status,
          })
          .where(eq(monitors.id, existing.id))
          .returning(),
      );
      await ctx.scheduler.schedule(monitor);
      if (!monitor.paused && targetChanged) await ctx.scheduler.checkNow(monitor.id);
      return monitor;
    }),

  setPaused: protectedProcedure
    .input(idInput.extend({ paused: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await findOwnedMonitor(ctx.db, ctx.userId, input.id);
      const monitor = first(
        await ctx.db
          .update(monitors)
          .set({ paused: input.paused, status: input.paused ? "paused" : "pending" })
          .where(eq(monitors.id, input.id))
          .returning(),
      );
      await ctx.scheduler.schedule(monitor);
      if (!input.paused) await ctx.scheduler.checkNow(input.id);
      return monitor;
    }),

  checkNow: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const monitor = await findOwnedMonitor(ctx.db, ctx.userId, input.id);
    if (monitor.paused)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Resume the monitor first" });
    await ctx.scheduler.checkNow(monitor.id);
    return { queued: true };
  }),

  delete: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    await findOwnedMonitor(ctx.db, ctx.userId, input.id);
    await ctx.db.delete(monitors).where(eq(monitors.id, input.id));
    await ctx.scheduler.unschedule(input.id);
    return { id: input.id };
  }),
});
