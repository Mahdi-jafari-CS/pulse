import { describe, expect, it } from "vitest";
import { createRandom, generateHistory } from "./history";

const now = new Date("2026-03-10T12:34:00Z");

describe("createRandom", () => {
  it("is deterministic for a seed", () => {
    const a = createRandom(42);
    const b = createRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("generateHistory", () => {
  it("creates one check per hour", () => {
    const { checks } = generateHistory(
      { baseMs: 100, jitterMs: 10, blipRate: 0, outages: [] },
      { days: 2, now, seed: 1, isHttp: true },
    );
    expect(checks).toHaveLength(48);
    expect(checks.every((c) => c.status === "up" && c.statusCode === 200)).toBe(true);
    expect(checks.at(-1)!.checkedAt.getTime()).toBeLessThan(now.getTime());
  });

  it("marks outages as down and returns resolved incidents", () => {
    const { checks, incidents } = generateHistory(
      {
        baseMs: 100,
        jitterMs: 10,
        blipRate: 0,
        outages: [{ daysAgo: 1, hour: 3, hours: 2, cause: "boom" }],
      },
      { days: 3, now, seed: 1, isHttp: false },
    );
    const down = checks.filter((c) => c.status === "down");
    expect(down).toHaveLength(2);
    expect(down.every((c) => c.error === "boom" && c.statusCode === null)).toBe(true);
    expect(incidents).toEqual([
      {
        cause: "boom",
        startedAt: new Date("2026-03-09T03:00:00Z"),
        resolvedAt: new Date("2026-03-09T05:00:00Z"),
      },
    ]);
  });
});
