import { buildAlertEmail, buildAlertPayload } from "@pulse/core";
import { describeTarget } from "@pulse/core/checks";
import { SIGNATURE_HEADER, signPayload } from "@pulse/core/signing";
import type { MonitorStore } from "@pulse/db";
import type { AlertJobData } from "@pulse/queue";
import nodemailer from "nodemailer";

export interface WebhookResponse {
  ok: boolean;
  status: number;
}

export interface AlertTransports {
  sendWebhook: (
    url: string,
    body: string,
    headers: Record<string, string>,
  ) => Promise<WebhookResponse>;
  /** Undefined when SMTP is not configured. */
  sendEmail?: (to: string, subject: string, text: string) => Promise<void>;
}

export interface AlertDeps extends AlertTransports {
  store: MonitorStore;
  publicUrl: string;
  now?: () => Date;
}

export type AlertResult = { result: "sent" | "skipped"; channelType?: string; reason?: string };

/**
 * Delivers one alert. Throws on a failed delivery so BullMQ retries it
 * with exponential backoff.
 */
export async function deliverAlert(data: AlertJobData, deps: AlertDeps): Promise<AlertResult> {
  const channel = await deps.store.getAlertChannel(data.channelId);
  if (!channel || !channel.enabled)
    return { result: "skipped", reason: "channel removed or disabled" };

  const monitor = await deps.store.getMonitor(data.monitorId);
  if (!monitor) return { result: "skipped", channelType: channel.type, reason: "monitor removed" };

  const incident = data.incidentId ? await deps.store.getIncident(data.incidentId) : undefined;
  const payload = buildAlertPayload(
    {
      event: data.event,
      monitor: { id: monitor.id, name: monitor.name, target: describeTarget(monitor) },
      incident,
      dashboardUrl: `${deps.publicUrl.replace(/\/$/, "")}/dashboard/monitors/${monitor.id}`,
    },
    deps.now?.(),
  );

  if (channel.type === "webhook") {
    const body = JSON.stringify(payload);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "user-agent": "PulseAlerts/1.0",
      "x-pulse-event": data.event,
    };
    if (channel.secret) {
      headers[SIGNATURE_HEADER] = signPayload(channel.secret, body, Math.floor(Date.now() / 1000));
    }
    const response = await deps.sendWebhook(channel.target, body, headers);
    if (!response.ok) throw new Error(`Webhook responded with status ${response.status}`);
    return { result: "sent", channelType: "webhook" };
  }

  if (!deps.sendEmail) {
    return { result: "skipped", channelType: "email", reason: "SMTP_URL is not configured" };
  }
  const email = buildAlertEmail(payload);
  await deps.sendEmail(channel.target, email.subject, email.text);
  return { result: "sent", channelType: "email" };
}

export function createTransports(options: { smtpUrl?: string; smtpFrom: string }): AlertTransports {
  const mailer = options.smtpUrl ? nodemailer.createTransport(options.smtpUrl) : undefined;
  return {
    async sendWebhook(url, body, headers) {
      const response = await fetch(url, {
        method: "POST",
        body,
        headers,
        signal: AbortSignal.timeout(10000),
      });
      await response.body?.cancel();
      return { ok: response.ok, status: response.status };
    },
    sendEmail: mailer
      ? async (to, subject, text) => {
          await mailer.sendMail({ from: options.smtpFrom, to, subject, text });
        }
      : undefined,
  };
}
