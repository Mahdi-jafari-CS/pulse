import { describe, expect, it } from "vitest";
import { buildAlertEmail, buildAlertPayload } from "./alerts";
import { decideIncident, describeFailure } from "./incidents";
import {
  alertChannelInputSchema,
  maintenanceInputSchema,
  monitorInputSchema,
  statusPageInputSchema,
} from "./schemas";
import { signPayload, verifySignature } from "./signing";
import { isValidStatusExpression, parseStatusExpression } from "./status-codes";

describe("decideIncident", () => {
  it.each([
    ["down", false, "open"],
    ["down", true, "none"],
    ["up", true, "resolve"],
    ["up", false, "none"],
  ] as const)("%s with open incident=%s → %s", (status, open, action) => {
    expect(decideIncident(status, open)).toBe(action);
  });

  it("describes failures", () => {
    expect(describeFailure({ error: "ECONNREFUSED" })).toBe("ECONNREFUSED");
    expect(describeFailure({ statusCode: 503 })).toBe("Unexpected status code 503");
  });
});

describe("status code expressions", () => {
  it("validates expressions", () => {
    expect(isValidStatusExpression("200-299")).toBe(true);
    expect(isValidStatusExpression("200, 204,301-302")).toBe(true);
    expect(isValidStatusExpression("299-200")).toBe(false);
    expect(isValidStatusExpression("abc")).toBe(false);
    expect(isValidStatusExpression("700")).toBe(false);
  });
  it("matches codes", () => {
    const matches = parseStatusExpression("200-299,301");
    expect(matches(204)).toBe(true);
    expect(matches(301)).toBe(true);
    expect(matches(302)).toBe(false);
    expect(matches(500)).toBe(false);
  });
});

describe("monitorInputSchema", () => {
  it("parses an HTTP monitor with defaults", () => {
    const parsed = monitorInputSchema.parse({
      type: "http",
      name: " API ",
      url: "https://example.com/health",
      keyword: "",
    });
    expect(parsed).toMatchObject({
      type: "http",
      name: "API",
      method: "GET",
      expectedStatus: "200-299",
      intervalSeconds: 60,
      retries: 2,
      keyword: undefined,
    });
  });

  it("rejects non-http URLs and bad status expressions", () => {
    expect(
      monitorInputSchema.safeParse({ type: "http", name: "x", url: "ftp://example.com" }).success,
    ).toBe(false);
    expect(
      monitorInputSchema.safeParse({
        type: "http",
        name: "x",
        url: "https://example.com",
        expectedStatus: "2xx",
      }).success,
    ).toBe(false);
  });

  it("parses a TCP monitor and coerces the port", () => {
    const parsed = monitorInputSchema.parse({
      type: "tcp",
      name: "DB",
      host: "db.internal",
      port: "5432",
    });
    expect(parsed).toMatchObject({ type: "tcp", port: 5432 });
  });

  it("enforces the minimum interval", () => {
    expect(
      monitorInputSchema.safeParse({
        type: "tcp",
        name: "DB",
        host: "db",
        port: 1,
        intervalSeconds: 5,
      }).success,
    ).toBe(false);
  });
});

describe("other schemas", () => {
  it("normalises status page slugs", () => {
    expect(statusPageInputSchema.parse({ title: "Acme", slug: "Acme-Status" }).slug).toBe(
      "acme-status",
    );
    expect(statusPageInputSchema.safeParse({ title: "Acme", slug: "acme status" }).success).toBe(
      false,
    );
  });

  it("requires maintenance windows to end after they start", () => {
    const result = maintenanceInputSchema.safeParse({
      statusPageId: "6f1c1f1e-5a3c-4c5e-9a3e-1f2b3c4d5e6f",
      title: "DB upgrade",
      startsAt: "2026-03-10T10:00:00Z",
      endsAt: "2026-03-10T09:00:00Z",
    });
    expect(result.success).toBe(false);
  });

  it("validates alert channel targets", () => {
    expect(
      alertChannelInputSchema.safeParse({ type: "email", name: "Ops", target: "ops@example.com" })
        .success,
    ).toBe(true);
    expect(
      alertChannelInputSchema.safeParse({ type: "webhook", name: "Hook", target: "not a url" })
        .success,
    ).toBe(false);
  });
});

describe("alerts", () => {
  const monitor = { id: "m1", name: "API", target: "https://api.example.com" };
  const startedAt = new Date("2026-03-10T10:00:00Z");

  it("builds an opened payload", () => {
    const payload = buildAlertPayload(
      { event: "incident.opened", monitor, incident: { id: "i1", cause: "Timed out", startedAt } },
      new Date("2026-03-10T10:00:05Z"),
    );
    expect(payload.summary).toBe("API is down: Timed out");
    expect(payload.incident?.durationMs).toBeNull();
    expect(buildAlertEmail(payload).subject).toBe("[DOWN] API is down: Timed out");
  });

  it("builds a resolved payload with the duration", () => {
    const payload = buildAlertPayload({
      event: "incident.resolved",
      monitor,
      incident: {
        id: "i1",
        cause: "Timed out",
        startedAt,
        resolvedAt: new Date("2026-03-10T10:12:00Z"),
      },
    });
    expect(payload.summary).toBe("API is back up after 12m");
    expect(payload.incident?.durationMs).toBe(12 * 60_000);
  });
});

describe("webhook signing", () => {
  it("round-trips a signature", () => {
    const header = signPayload("s3cret", '{"a":1}', 1_700_000_000);
    expect(verifySignature("s3cret", '{"a":1}', header, { now: 1_700_000_010 })).toBe(true);
  });
  it("rejects tampered bodies, wrong secrets and stale timestamps", () => {
    const header = signPayload("s3cret", '{"a":1}', 1_700_000_000);
    expect(verifySignature("s3cret", '{"a":2}', header, { now: 1_700_000_000 })).toBe(false);
    expect(verifySignature("other", '{"a":1}', header, { now: 1_700_000_000 })).toBe(false);
    expect(verifySignature("s3cret", '{"a":1}', header, { now: 1_700_009_999 })).toBe(false);
    expect(verifySignature("s3cret", '{"a":1}', "garbage")).toBe(false);
  });
});
