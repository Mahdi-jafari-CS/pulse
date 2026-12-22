import type { BarStatus, DailyBar, MonitorStatus, OverallStatus } from "./types";

export interface DailyCount {
  /** ISO date (YYYY-MM-DD) in UTC. */
  date: string;
  up: number;
  total: number;
}

export interface TimeWindow {
  startsAt: Date;
  endsAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Uptime ratio (0..1) for a set of up/total counts, or null when nothing was checked. */
export function uptimeRatio(up: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.min(1, Math.max(0, up / total));
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Thresholds used for the coloured bars on status pages. */
export function barStatusFor(uptime: number | null): BarStatus {
  if (uptime === null) return "nodata";
  if (uptime >= 0.999) return "up";
  if (uptime >= 0.95) return "degraded";
  return "down";
}

function overlapsDay(window: TimeWindow, dayStart: number): boolean {
  const dayEnd = dayStart + DAY_MS;
  return window.startsAt.getTime() < dayEnd && window.endsAt.getTime() > dayStart;
}

/**
 * Builds one bar per day for the last `days` days, oldest first, ending with `now`'s day.
 * Days with no checks but a maintenance window are shown as maintenance.
 */
export function buildDailyBars(
  counts: DailyCount[],
  options: { days?: number; now?: Date; maintenance?: TimeWindow[] } = {},
): DailyBar[] {
  const days = options.days ?? 90;
  const now = options.now ?? new Date();
  const maintenance = options.maintenance ?? [];
  const byDate = new Map(counts.map((c) => [c.date, c]));

  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const bars: DailyBar[] = [];

  for (let i = days - 1; i >= 0; i--) {
    const dayStart = todayStart - i * DAY_MS;
    const date = toIsoDate(new Date(dayStart));
    const count = byDate.get(date);
    const uptime = count ? uptimeRatio(count.up, count.total) : null;
    let status = barStatusFor(uptime);
    if (status !== "up" && maintenance.some((w) => overlapsDay(w, dayStart))) {
      status = "maintenance";
    }
    bars.push({ date, uptime, status, checks: count?.total ?? 0 });
  }
  return bars;
}

/** Aggregates bars into an overall ratio, weighting each day by its number of checks. */
export function aggregateUptime(counts: DailyCount[]): number | null {
  const up = counts.reduce((sum, c) => sum + c.up, 0);
  const total = counts.reduce((sum, c) => sum + c.total, 0);
  return uptimeRatio(up, total);
}

export function isWithin(window: TimeWindow, at: Date): boolean {
  return window.startsAt.getTime() <= at.getTime() && at.getTime() < window.endsAt.getTime();
}

/** The headline status for a status page. */
export function overallStatus(
  statuses: MonitorStatus[],
  options: { inMaintenance?: boolean } = {},
): OverallStatus {
  if (options.inMaintenance) return "maintenance";
  const active = statuses.filter((s) => s !== "paused");
  if (active.length === 0) return "unknown";
  const down = active.filter((s) => s === "down").length;
  if (down === 0) return active.every((s) => s === "pending") ? "unknown" : "operational";
  if (down === active.length) return "outage";
  return "degraded";
}

export function formatPercent(ratio: number | null, digits = 2): string {
  if (ratio === null) return "—";
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** Human readable duration such as "2h 5m" or "45s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  const totalSeconds = Math.floor(ms / 1000);
  const d = Math.floor(totalSeconds / 86400);
  const h = Math.floor((totalSeconds % 86400) / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m && !d) parts.push(`${m}m`);
  if (!d && !h && (s || parts.length === 0)) parts.push(`${s}s`);
  return parts.join(" ");
}
