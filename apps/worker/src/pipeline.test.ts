import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { verifySignature } from "@pulse/core/signing";
import {
  alertChannels,
  createDatabase,
  incidents,
  monitors,
  users,
  type DatabaseHandle,
} from "@pulse/db";
import { createQueues, createRedis, scheduleMonitor } from "@pulse/queue";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type PulseWorker } from "./app";
import { loadConfig } from "./config";
import { silentLogger } from "./logger";

const enabled = Boolean(process.env.DATABASE_URL && process.env.REDIS_URL);

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 20000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 200));
  }
}

/**
 * Runs the real worker against Postgres and Redis: a monitor pointing at a local
 * HTTP server goes down, an incident opens, a signed webhook arrives, then it recovers.
 */
describe.skipIf(!enabled)("check pipeline (integration)", () => {
  const prefix = `pulse-it-${randomUUID()}`;
  let database: DatabaseHandle;
  let worker: PulseWorker;
  let target: Server;
  let targetUrl: string;
  let healthy = true;
  const webhooks: { body: string; signature: string }[] = [];
  let userId: string;

  beforeAll(async () => {
    database = createDatabase(process.env.DATABASE_URL, { max: 2 });
    await migrate(database.db, { migrationsFolder: "../../packages/db/drizzle" });

    target = createServer((req, res) => {
      if (req.url === "/hook") {
        let body = "";
        req.on("data", (chunk: Buffer) => (body += chunk.toString()));
        req.on("end", () => {
          webhooks.push({ body, signature: String(req.headers["x-pulse-signature"]) });
          res.end("ok");
        });
        return;
      }
      res.statusCode = healthy ? 200 : 503;
      res.end(healthy ? "ok" : "down");
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    targetUrl = `http://127.0.0.1:${(target.address() as AddressInfo).port}`;

    const [user] = await database.db
      .insert(users)
      .values({ email: `it-${randomUUID()}@pulse.test` })
      .returning();
    userId = user!.id;
    await database.db.insert(alertChannels).values({
      userId,
      type: "webhook",
      name: "Test hook",
      target: `${targetUrl}/hook`,
      secret: "integration",
    });

    worker = await startWorker(
      loadConfig({
        ...process.env,
        QUEUE_PREFIX: prefix,
        METRICS_PORT: "0",
        RETRY_DELAY_MS: "0",
        CHECK_CONCURRENCY: "4",
      }),
      silentLogger,
    );
  });

  afterAll(async () => {
    await worker?.stop();
    const redis = createRedis();
    const queues = createQueues(redis, { prefix });
    await queues.checks.obliterate({ force: true });
    await queues.alerts.obliterate({ force: true });
    await queues.close();
    await redis.quit();
    if (userId) await database.db.delete(users).where(eq(users.id, userId));
    await database?.close();
    await new Promise((resolve) => target?.close(resolve));
  });

  it("opens and resolves incidents and delivers signed webhooks", async () => {
    healthy = false;
    const [monitor] = await database.db
      .insert(monitors)
      .values({
        userId,
        name: "Local",
        type: "http",
        url: `${targetUrl}/health`,
        intervalSeconds: 20,
        retries: 0,
      })
      .returning();

    const redis = createRedis();
    const queues = createQueues(redis, { prefix });
    try {
      await scheduleMonitor(queues.checks, monitor!);

      const incident = await waitFor(() =>
        database.db.query.incidents.findFirst({ where: eq(incidents.monitorId, monitor!.id) }),
      );
      expect(incident.cause).toBe("Expected status 200-299, got 503");
      const opened = await waitFor(async () =>
        webhooks.find((w) => w.body.includes("incident.opened")),
      );
      expect(verifySignature("integration", opened.body, opened.signature)).toBe(true);

      healthy = true;
      // A manual check triggers recovery without waiting for the next interval.
      await queues.checks.add("check", { monitorId: monitor!.id, manual: true });
      const resolved = await waitFor(async () => {
        const row = await database.db.query.incidents.findFirst({
          where: eq(incidents.id, incident.id),
        });
        return row?.resolvedAt ? row : undefined;
      });
      expect(resolved.resolvedAt).toBeInstanceOf(Date);
      await waitFor(async () => webhooks.find((w) => w.body.includes("incident.resolved")));

      const metrics = await (await fetch(`http://127.0.0.1:${worker.metricsPort}/metrics`)).text();
      expect(metrics).toMatch(
        /pulse_checks_total\{monitor="Local",type="http",status="down"\} \d+/,
      );
    } finally {
      await queues.close();
      await redis.quit();
    }
  });
});
