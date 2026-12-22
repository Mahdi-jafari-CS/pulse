import type { CheckOutcome } from "@pulse/core";
import type { AlertChannel, Incident, Monitor, MonitorStore } from "@pulse/db";

let counter = 0;
const id = () => `id-${++counter}`;

export function makeMonitor(overrides: Partial<Monitor> = {}): Monitor {
  const now = new Date();
  return {
    id: id(),
    userId: "user-1",
    name: "API",
    type: "http",
    url: "https://api.example.com/health",
    method: "GET",
    expectedStatus: "200-299",
    keyword: null,
    host: null,
    port: null,
    intervalSeconds: 60,
    timeoutMs: 5000,
    retries: 2,
    paused: false,
    status: "pending",
    lastCheckedAt: null,
    lastResponseTimeMs: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeChannel(overrides: Partial<AlertChannel> = {}): AlertChannel {
  return {
    id: id(),
    userId: "user-1",
    type: "webhook",
    name: "Hook",
    target: "https://hooks.example.com/pulse",
    secret: null,
    enabled: true,
    createdAt: new Date(),
    ...overrides,
  };
}

/** In-memory MonitorStore with the same incident semantics as the SQL one. */
export class FakeStore implements MonitorStore {
  monitors = new Map<string, Monitor>();
  incidents: Incident[] = [];
  checks: (CheckOutcome & { monitorId: string; at: Date })[] = [];
  channels: AlertChannel[] = [];

  async getMonitor(monitorId: string) {
    return this.monitors.get(monitorId);
  }
  async listMonitors() {
    return [...this.monitors.values()];
  }
  async recordCheck(monitorId: string, outcome: CheckOutcome, at: Date) {
    this.checks.push({ ...outcome, monitorId, at });
    const monitor = this.monitors.get(monitorId);
    if (monitor && !monitor.paused) {
      monitor.status = outcome.status;
      monitor.lastCheckedAt = at;
      monitor.lastResponseTimeMs = outcome.responseTimeMs;
    }
  }
  async getOpenIncident(monitorId: string) {
    return this.incidents.find((i) => i.monitorId === monitorId && !i.resolvedAt);
  }
  async openIncident(monitorId: string, cause: string, at: Date) {
    if (await this.getOpenIncident(monitorId)) return undefined;
    const incident: Incident = { id: id(), monitorId, cause, startedAt: at, resolvedAt: null };
    this.incidents.push(incident);
    return incident;
  }
  async resolveIncident(incidentId: string, at: Date) {
    const incident = this.incidents.find((i) => i.id === incidentId && !i.resolvedAt);
    if (!incident) return undefined;
    incident.resolvedAt = at;
    return incident;
  }
  async getIncident(incidentId: string) {
    return this.incidents.find((i) => i.id === incidentId);
  }
  async listAlertChannels(userId: string) {
    return this.channels.filter((c) => c.userId === userId && c.enabled);
  }
  async getAlertChannel(channelId: string) {
    return this.channels.find((c) => c.id === channelId);
  }
  async countOpenIncidents() {
    return this.incidents.filter((i) => !i.resolvedAt).length;
  }
}
