import type { AlertPayload } from "@pulse/core";
import { SIGNATURE_HEADER, verifySignature } from "@pulse/core/signing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deliverAlert, type AlertDeps } from "./alerts";
import { FakeStore, makeChannel, makeMonitor } from "./test/fake-store";

describe("deliverAlert", () => {
  let store: FakeStore;
  let deps: AlertDeps;
  let sent: { url: string; body: string; headers: Record<string, string> }[];

  beforeEach(() => {
    store = new FakeStore();
    sent = [];
    deps = {
      store,
      publicUrl: "https://pulse.example.com/",
      now: () => new Date("2026-03-10T10:00:00Z"),
      sendWebhook: async (url, body, headers) => {
        sent.push({ url, body, headers });
        return { ok: true, status: 200 };
      },
    };
  });

  async function setup(channelOverrides = {}) {
    const monitor = makeMonitor({ name: "API" });
    store.monitors.set(monitor.id, monitor);
    const channel = makeChannel(channelOverrides);
    store.channels.push(channel);
    const incident = await store.openIncident(
      monitor.id,
      "Timed out",
      new Date("2026-03-10T09:58:00Z"),
    );
    return { monitor, channel, incident: incident! };
  }

  it("posts a signed JSON payload to webhooks", async () => {
    const { monitor, channel, incident } = await setup({ secret: "s3cret" });

    const result = await deliverAlert(
      {
        channelId: channel.id,
        event: "incident.opened",
        monitorId: monitor.id,
        incidentId: incident.id,
      },
      deps,
    );

    expect(result).toEqual({ result: "sent", channelType: "webhook" });
    expect(sent).toHaveLength(1);
    const [request] = sent;
    const payload = JSON.parse(request!.body) as AlertPayload;
    expect(payload).toMatchObject({
      event: "incident.opened",
      summary: "API is down: Timed out",
      url: `https://pulse.example.com/dashboard/monitors/${monitor.id}`,
      incident: { id: incident.id, cause: "Timed out" },
    });
    expect(request!.headers["x-pulse-event"]).toBe("incident.opened");
    expect(verifySignature("s3cret", request!.body, request!.headers[SIGNATURE_HEADER]!)).toBe(
      true,
    );
  });

  it("does not sign when the channel has no secret", async () => {
    const { monitor, channel } = await setup();
    await deliverAlert({ channelId: channel.id, event: "test", monitorId: monitor.id }, deps);
    expect(sent[0]!.headers[SIGNATURE_HEADER]).toBeUndefined();
  });

  it("throws on a failed webhook so the job is retried", async () => {
    const { monitor, channel } = await setup();
    deps.sendWebhook = async () => ({ ok: false, status: 502 });
    await expect(
      deliverAlert({ channelId: channel.id, event: "test", monitorId: monitor.id }, deps),
    ).rejects.toThrow("Webhook responded with status 502");
  });

  it("sends email when SMTP is configured", async () => {
    const { monitor, channel, incident } = await setup({
      type: "email",
      target: "ops@example.com",
    });
    const sendEmail = vi.fn(async () => {});
    const result = await deliverAlert(
      {
        channelId: channel.id,
        event: "incident.opened",
        monitorId: monitor.id,
        incidentId: incident.id,
      },
      { ...deps, sendEmail },
    );
    expect(result).toEqual({ result: "sent", channelType: "email" });
    expect(sendEmail).toHaveBeenCalledWith(
      "ops@example.com",
      "[DOWN] API is down: Timed out",
      expect.stringContaining("Cause: Timed out"),
    );
  });

  it("skips email without SMTP, and removed or disabled channels", async () => {
    const { monitor, channel } = await setup({ type: "email", target: "ops@example.com" });
    expect(
      await deliverAlert({ channelId: channel.id, event: "test", monitorId: monitor.id }, deps),
    ).toMatchObject({ result: "skipped", reason: "SMTP_URL is not configured" });

    const disabled = makeChannel({ enabled: false });
    store.channels.push(disabled);
    expect(
      await deliverAlert({ channelId: disabled.id, event: "test", monitorId: monitor.id }, deps),
    ).toMatchObject({ result: "skipped" });
    expect(
      await deliverAlert({ channelId: "missing", event: "test", monitorId: monitor.id }, deps),
    ).toMatchObject({ result: "skipped" });
  });
});
