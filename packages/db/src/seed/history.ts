/**
 * Deterministic synthetic check history, so a fresh install has 90 days of
 * realistic data for the charts and status page bars.
 */

export interface Outage {
  /** Days before now when the outage started. */
  daysAgo: number;
  /** Hour of day (UTC) the outage started. */
  hour: number;
  /** Length in hours. */
  hours: number;
  cause: string;
}

export interface HistoryProfile {
  baseMs: number;
  jitterMs: number;
  outages: Outage[];
  /** Probability that an isolated check fails (blips that do not open incidents). */
  blipRate: number;
}

export interface SyntheticCheck {
  status: "up" | "down";
  responseTimeMs: number;
  statusCode: number | null;
  error: string | null;
  checkedAt: Date;
}

export interface SyntheticIncident {
  cause: string;
  startedAt: Date;
  resolvedAt: Date;
}

/** Small, fast, seedable PRNG (mulberry32). */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3600 * 1000;

export function generateHistory(
  profile: HistoryProfile,
  options: { days: number; now: Date; seed: number; isHttp: boolean },
): { checks: SyntheticCheck[]; incidents: SyntheticIncident[] } {
  const random = createRandom(options.seed);
  const end = Math.floor(options.now.getTime() / HOUR) * HOUR;
  const start = end - options.days * 24 * HOUR;
  const dayStart = (daysAgo: number) =>
    Date.UTC(options.now.getUTCFullYear(), options.now.getUTCMonth(), options.now.getUTCDate()) -
    daysAgo * 24 * HOUR;

  const windows = profile.outages.map((o) => {
    const startedAt = dayStart(o.daysAgo) + o.hour * HOUR;
    return { ...o, startedAt, endsAt: startedAt + o.hours * HOUR };
  });

  const checks: SyntheticCheck[] = [];
  for (let t = start; t < end; t += HOUR) {
    const outage = windows.find((w) => t >= w.startedAt && t < w.endsAt);
    const hourOfDay = new Date(t).getUTCHours();
    // Busier (slower) during the working day.
    const load = 1 + 0.25 * Math.sin(((hourOfDay - 8) / 24) * 2 * Math.PI);
    const latency = Math.round(profile.baseMs * load + random() * profile.jitterMs);

    if (outage) {
      checks.push({
        status: "down",
        responseTimeMs: options.isHttp ? latency * 3 : 10000,
        statusCode: options.isHttp ? 503 : null,
        error: outage.cause,
        checkedAt: new Date(t),
      });
    } else if (random() < profile.blipRate) {
      checks.push({
        status: "down",
        responseTimeMs: 10000,
        statusCode: null,
        error: "Timed out after 10000ms",
        checkedAt: new Date(t),
      });
    } else {
      checks.push({
        status: "up",
        responseTimeMs: latency,
        statusCode: options.isHttp ? 200 : null,
        error: null,
        checkedAt: new Date(t),
      });
    }
  }

  const incidents = windows
    .filter((w) => w.endsAt <= end && w.startedAt >= start)
    .map((w) => ({
      cause: w.cause,
      startedAt: new Date(w.startedAt),
      resolvedAt: new Date(w.endsAt),
    }));

  return { checks, incidents };
}
