import { formatDuration } from "./uptime";

export type AlertEvent = "incident.opened" | "incident.resolved" | "test";

export interface AlertContext {
  event: AlertEvent;
  monitor: { id: string; name: string; target: string };
  incident?: { id: string; cause: string; startedAt: Date; resolvedAt?: Date | null };
  dashboardUrl?: string;
}

export interface AlertPayload {
  event: AlertEvent;
  summary: string;
  monitor: { id: string; name: string; target: string };
  incident: {
    id: string;
    cause: string;
    startedAt: string;
    resolvedAt: string | null;
    durationMs: number | null;
  } | null;
  url: string | null;
  sentAt: string;
}

export function alertSummary(ctx: AlertContext): string {
  const { monitor, incident } = ctx;
  switch (ctx.event) {
    case "incident.opened":
      return `${monitor.name} is down: ${incident?.cause ?? "check failed"}`;
    case "incident.resolved": {
      const duration =
        incident?.resolvedAt && incident.startedAt
          ? ` after ${formatDuration(incident.resolvedAt.getTime() - incident.startedAt.getTime())}`
          : "";
      return `${monitor.name} is back up${duration}`;
    }
    case "test":
      return `Test alert from Pulse for ${monitor.name}`;
  }
}

export function buildAlertPayload(ctx: AlertContext, now: Date = new Date()): AlertPayload {
  const { incident } = ctx;
  return {
    event: ctx.event,
    summary: alertSummary(ctx),
    monitor: ctx.monitor,
    incident: incident
      ? {
          id: incident.id,
          cause: incident.cause,
          startedAt: incident.startedAt.toISOString(),
          resolvedAt: incident.resolvedAt ? incident.resolvedAt.toISOString() : null,
          durationMs: incident.resolvedAt
            ? incident.resolvedAt.getTime() - incident.startedAt.getTime()
            : null,
        }
      : null,
    url: ctx.dashboardUrl ?? null,
    sentAt: now.toISOString(),
  };
}

export function buildAlertEmail(payload: AlertPayload): { subject: string; text: string } {
  const lines = [
    payload.summary,
    "",
    `Monitor: ${payload.monitor.name}`,
    `Target: ${payload.monitor.target}`,
  ];
  if (payload.incident) {
    lines.push(`Started: ${payload.incident.startedAt}`);
    if (payload.incident.resolvedAt) lines.push(`Resolved: ${payload.incident.resolvedAt}`);
    lines.push(`Cause: ${payload.incident.cause}`);
  }
  if (payload.url) lines.push("", payload.url);
  const prefix =
    payload.event === "incident.opened"
      ? "[DOWN]"
      : payload.event === "incident.resolved"
        ? "[UP]"
        : "[TEST]";
  return { subject: `${prefix} ${payload.summary}`, text: lines.join("\n") };
}
