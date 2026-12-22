import { describe, expect, it } from "vitest";
import {
  aggregateUptime,
  barStatusFor,
  buildDailyBars,
  formatDuration,
  formatPercent,
  overallStatus,
  uptimeRatio,
} from "./uptime";

describe("uptimeRatio", () => {
  it("returns null when nothing was checked", () => {
    expect(uptimeRatio(0, 0)).toBeNull();
  });
  it("computes the ratio", () => {
    expect(uptimeRatio(99, 100)).toBe(0.99);
  });
});

describe("barStatusFor", () => {
  it.each([
    [null, "nodata"],
    [1, "up"],
    [0.9995, "up"],
    [0.97, "degraded"],
    [0.5, "down"],
  ] as const)("maps %s to %s", (uptime, status) => {
    expect(barStatusFor(uptime)).toBe(status);
  });
});

describe("buildDailyBars", () => {
  const now = new Date("2026-03-10T15:00:00Z");

  it("returns one bar per day, oldest first, ending today", () => {
    const bars = buildDailyBars([], { days: 90, now });
    expect(bars).toHaveLength(90);
    expect(bars.at(-1)?.date).toBe("2026-03-10");
    expect(bars[0]?.date).toBe("2025-12-11");
    expect(bars.every((b) => b.status === "nodata")).toBe(true);
  });

  it("fills in days that have checks", () => {
    const bars = buildDailyBars(
      [
        { date: "2026-03-09", up: 1440, total: 1440 },
        { date: "2026-03-10", up: 900, total: 1000 },
      ],
      { days: 3, now },
    );
    expect(bars.map((b) => b.status)).toEqual(["nodata", "up", "down"]);
    expect(bars[2]?.uptime).toBe(0.9);
    expect(bars[2]?.checks).toBe(1000);
  });

  it("marks days covered by maintenance", () => {
    const bars = buildDailyBars([{ date: "2026-03-10", up: 50, total: 100 }], {
      days: 2,
      now,
      maintenance: [
        { startsAt: new Date("2026-03-10T01:00:00Z"), endsAt: new Date("2026-03-10T03:00:00Z") },
      ],
    });
    expect(bars.map((b) => b.status)).toEqual(["nodata", "maintenance"]);
  });
});

describe("aggregateUptime", () => {
  it("weights days by number of checks", () => {
    expect(
      aggregateUptime([
        { date: "a", up: 100, total: 100 },
        { date: "b", up: 0, total: 300 },
      ]),
    ).toBe(0.25);
  });
});

describe("overallStatus", () => {
  it("is operational when everything is up", () => {
    expect(overallStatus(["up", "up", "paused"])).toBe("operational");
  });
  it("is degraded when some monitors are down", () => {
    expect(overallStatus(["up", "down"])).toBe("degraded");
  });
  it("is an outage when all are down", () => {
    expect(overallStatus(["down", "down"])).toBe("outage");
  });
  it("prefers maintenance", () => {
    expect(overallStatus(["down"], { inMaintenance: true })).toBe("maintenance");
  });
  it("is unknown without data", () => {
    expect(overallStatus([])).toBe("unknown");
    expect(overallStatus(["pending"])).toBe("unknown");
  });
});

describe("formatting", () => {
  it("formats percentages", () => {
    expect(formatPercent(0.99987)).toBe("99.99%");
    expect(formatPercent(null)).toBe("—");
  });
  it("formats durations", () => {
    expect(formatDuration(450)).toBe("450ms");
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(125 * 60_000)).toBe("2h 5m");
    expect(formatDuration(26 * 3600_000)).toBe("1d 2h");
  });
});
