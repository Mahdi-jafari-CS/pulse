export const MONITOR_TYPES = ["http", "tcp"] as const;
export type MonitorType = (typeof MONITOR_TYPES)[number];

export const MONITOR_STATUSES = ["pending", "up", "down", "paused"] as const;
export type MonitorStatus = (typeof MONITOR_STATUSES)[number];

export type CheckStatus = "up" | "down";

export interface CheckResult {
  status: CheckStatus;
  /** Wall-clock time of the last attempt, in milliseconds. */
  responseTimeMs: number;
  statusCode?: number;
  error?: string;
}

export interface CheckOutcome extends CheckResult {
  /** How many attempts were made, 1 when the first one succeeded. */
  attempts: number;
}

export type BarStatus = "up" | "degraded" | "down" | "maintenance" | "nodata";

export interface DailyBar {
  /** ISO date (YYYY-MM-DD) in UTC. */
  date: string;
  /** Uptime ratio between 0 and 1, or null when there were no checks. */
  uptime: number | null;
  status: BarStatus;
  checks: number;
}

export type OverallStatus = "operational" | "degraded" | "outage" | "maintenance" | "unknown";
