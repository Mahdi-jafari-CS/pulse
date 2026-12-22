import type { CheckOutcome } from "@pulse/core";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Database } from "./client";
import {
  alertChannels,
  checks,
  incidents,
  monitors,
  type AlertChannel,
  type Incident,
  type Monitor,
} from "./schema";

/**
 * The persistence operations the worker needs. Kept behind an interface so the
 * check pipeline can be unit-tested with an in-memory fake.
 */
export interface MonitorStore {
  getMonitor(id: string): Promise<Monitor | undefined>;
  listMonitors(): Promise<Pick<Monitor, "id" | "intervalSeconds" | "paused">[]>;
  recordCheck(monitorId: string, outcome: CheckOutcome, at: Date): Promise<void>;
  getOpenIncident(monitorId: string): Promise<Incident | undefined>;
  /** Opens an incident, or returns undefined when another worker already opened one. */
  openIncident(monitorId: string, cause: string, at: Date): Promise<Incident | undefined>;
  resolveIncident(incidentId: string, at: Date): Promise<Incident | undefined>;
  getIncident(id: string): Promise<Incident | undefined>;
  listAlertChannels(userId: string): Promise<AlertChannel[]>;
  getAlertChannel(id: string): Promise<AlertChannel | undefined>;
  countOpenIncidents(): Promise<number>;
}

export function createMonitorStore(db: Database): MonitorStore {
  return {
    getMonitor: (id) => db.query.monitors.findFirst({ where: eq(monitors.id, id) }),

    listMonitors: () =>
      db
        .select({
          id: monitors.id,
          intervalSeconds: monitors.intervalSeconds,
          paused: monitors.paused,
        })
        .from(monitors),

    async recordCheck(monitorId, outcome, at) {
      await db.transaction(async (tx) => {
        await tx.insert(checks).values({
          monitorId,
          status: outcome.status,
          responseTimeMs: outcome.responseTimeMs,
          statusCode: outcome.statusCode ?? null,
          error: outcome.error ?? null,
          attempts: outcome.attempts,
          checkedAt: at,
        });
        await tx
          .update(monitors)
          .set({
            status: outcome.status,
            lastCheckedAt: at,
            lastResponseTimeMs: outcome.responseTimeMs,
          })
          .where(and(eq(monitors.id, monitorId), eq(monitors.paused, false)));
      });
    },

    getOpenIncident: (monitorId) =>
      db.query.incidents.findFirst({
        where: and(eq(incidents.monitorId, monitorId), isNull(incidents.resolvedAt)),
      }),

    async openIncident(monitorId, cause, at) {
      const [incident] = await db
        .insert(incidents)
        .values({ monitorId, cause, startedAt: at })
        .onConflictDoNothing()
        .returning();
      return incident;
    },

    async resolveIncident(incidentId, at) {
      const [incident] = await db
        .update(incidents)
        .set({ resolvedAt: at })
        .where(and(eq(incidents.id, incidentId), isNull(incidents.resolvedAt)))
        .returning();
      return incident;
    },

    getIncident: (id) => db.query.incidents.findFirst({ where: eq(incidents.id, id) }),

    listAlertChannels: (userId) =>
      db
        .select()
        .from(alertChannels)
        .where(and(eq(alertChannels.userId, userId), eq(alertChannels.enabled, true))),

    getAlertChannel: (id) => db.query.alertChannels.findFirst({ where: eq(alertChannels.id, id) }),

    async countOpenIncidents() {
      const [row] = await db
        .select({ value: count() })
        .from(incidents)
        .where(isNull(incidents.resolvedAt));
      return row?.value ?? 0;
    },
  };
}
