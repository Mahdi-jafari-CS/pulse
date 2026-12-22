import { SpanStatusCode, trace } from "@opentelemetry/api";
import {
  decideIncident,
  describeFailure,
  type CheckOutcome,
  type IncidentAction,
} from "@pulse/core";
import type { Monitor, MonitorStore } from "@pulse/db";
import type { AlertJobData, CheckJobData } from "@pulse/queue";
import type { Logger } from "./logger";
import type { WorkerMetrics } from "./metrics";

export interface CheckDeps {
  store: MonitorStore;
  runCheck: (monitor: Monitor) => Promise<CheckOutcome>;
  enqueueAlerts: (jobs: AlertJobData[]) => Promise<void>;
  /** Called for a job whose monitor no longer exists, to drop its schedule. */
  onMissingMonitor: (monitorId: string) => Promise<void>;
  metrics?: Pick<WorkerMetrics, "observeCheck">;
  logger: Logger;
  now?: () => Date;
}

export type CheckJobResult =
  | { skipped: "missing" | "paused" }
  | {
      status: CheckOutcome["status"];
      action: IncidentAction;
      incidentId?: string;
      attempts: number;
    };

const tracer = trace.getTracer("pulse-worker");

export function processCheck(data: CheckJobData, deps: CheckDeps): Promise<CheckJobResult> {
  return tracer.startActiveSpan("monitor.check", async (span) => {
    span.setAttribute("pulse.monitor.id", data.monitorId);
    try {
      const result = await runPipeline(data, deps);
      if ("skipped" in result) {
        span.setAttribute("pulse.check.skipped", result.skipped);
      } else {
        span.setAttributes({
          "pulse.check.status": result.status,
          "pulse.check.attempts": result.attempts,
          "pulse.incident.action": result.action,
        });
      }
      return result;
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

async function runPipeline(data: CheckJobData, deps: CheckDeps): Promise<CheckJobResult> {
  const { store, logger } = deps;
  const now = deps.now ?? (() => new Date());

  const monitor = await store.getMonitor(data.monitorId);
  if (!monitor) {
    logger.warn("Monitor no longer exists, removing its schedule", { monitorId: data.monitorId });
    await deps.onMissingMonitor(data.monitorId);
    return { skipped: "missing" };
  }
  if (monitor.paused) return { skipped: "paused" };

  trace.getActiveSpan()?.setAttributes({
    "pulse.monitor.name": monitor.name,
    "pulse.monitor.type": monitor.type,
  });

  const outcome = await deps.runCheck(monitor);
  const at = now();
  await store.recordCheck(monitor.id, outcome, at);
  deps.metrics?.observeCheck(monitor, outcome);

  const open = await store.getOpenIncident(monitor.id);
  const action = decideIncident(outcome.status, Boolean(open));
  let incidentId: string | undefined;

  if (action === "open") {
    const incident = await store.openIncident(monitor.id, describeFailure(outcome), at);
    // Undefined means another worker opened it first; that worker sends the alerts.
    if (incident) {
      incidentId = incident.id;
      logger.warn("Incident opened", {
        monitorId: monitor.id,
        monitor: monitor.name,
        cause: incident.cause,
      });
      await notify(deps, monitor, "incident.opened", incident.id);
    }
  } else if (action === "resolve" && open) {
    const resolved = await store.resolveIncident(open.id, at);
    if (resolved) {
      incidentId = resolved.id;
      logger.info("Incident resolved", { monitorId: monitor.id, monitor: monitor.name });
      await notify(deps, monitor, "incident.resolved", resolved.id);
    }
  }

  logger.debug("Check finished", {
    monitorId: monitor.id,
    status: outcome.status,
    responseTimeMs: outcome.responseTimeMs,
    attempts: outcome.attempts,
  });
  return { status: outcome.status, action, incidentId, attempts: outcome.attempts };
}

async function notify(
  deps: CheckDeps,
  monitor: Monitor,
  event: "incident.opened" | "incident.resolved",
  incidentId: string,
): Promise<void> {
  const channels = await deps.store.listAlertChannels(monitor.userId);
  if (channels.length === 0) return;
  await deps.enqueueAlerts(
    channels.map((channel) => ({
      channelId: channel.id,
      event,
      monitorId: monitor.id,
      incidentId,
    })),
  );
}
