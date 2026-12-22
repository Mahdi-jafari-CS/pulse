import { count, eq } from "drizzle-orm";
import { createDatabase, requireDatabaseUrl } from "../client";
import { hashPassword } from "../passwords";
import {
  alertChannels,
  checks,
  incidents,
  maintenanceWindows,
  monitors,
  statusPageMonitors,
  statusPages,
  users,
  type NewMonitor,
} from "../schema";
import { generateHistory, type HistoryProfile } from "../seed/history";

/**
 * Seeds a demo account with monitors, 90 days of history, a public status page
 * and a webhook alert channel. Options:
 *   --if-empty  only seed when the database has no users (used by docker compose)
 *   --reset     delete the demo account first
 */
const DEMO_EMAIL = process.env.DEMO_EMAIL ?? "demo@pulse.dev";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "pulse-demo";
const SELF_URL = (process.env.PULSE_SELF_URL ?? "http://localhost:3000").replace(/\/$/, "");
const DB_HOST = process.env.SEED_DB_HOST ?? "localhost";
const DB_PORT = Number(process.env.SEED_DB_PORT ?? 5432);
const REDIS_HOST = process.env.SEED_REDIS_HOST ?? "localhost";
const DAY = 24 * 3600 * 1000;

interface SeedMonitor {
  monitor: Omit<NewMonitor, "userId">;
  history: HistoryProfile | null;
}

const seedMonitors: SeedMonitor[] = [
  {
    monitor: {
      name: "Website",
      type: "http",
      url: `${SELF_URL}/api/health`,
      keyword: '"status":"ok"',
      intervalSeconds: 30,
    },
    history: {
      baseMs: 85,
      jitterMs: 40,
      blipRate: 0.001,
      outages: [{ daysAgo: 41, hour: 2, hours: 3, cause: "Expected status 200-299, got 502" }],
    },
  },
  {
    monitor: {
      name: "Public API",
      type: "http",
      url: "https://www.cloudflare.com/cdn-cgi/trace",
      keyword: "h=",
      intervalSeconds: 60,
    },
    history: {
      baseMs: 140,
      jitterMs: 90,
      blipRate: 0.002,
      outages: [
        { daysAgo: 63, hour: 14, hours: 1, cause: "Timed out after 10000ms" },
        { daysAgo: 12, hour: 9, hours: 2, cause: "Expected status 200-299, got 503" },
      ],
    },
  },
  {
    monitor: {
      name: "Docs",
      type: "http",
      url: "https://example.com",
      keyword: "Example Domain",
      intervalSeconds: 120,
    },
    history: { baseMs: 210, jitterMs: 120, blipRate: 0.001, outages: [] },
  },
  {
    monitor: { name: "PostgreSQL", type: "tcp", host: DB_HOST, port: DB_PORT, intervalSeconds: 30 },
    history: {
      baseMs: 2,
      jitterMs: 3,
      blipRate: 0,
      outages: [{ daysAgo: 20, hour: 1, hours: 1, cause: "ECONNREFUSED: connection refused" }],
    },
  },
  {
    monitor: { name: "Redis", type: "tcp", host: REDIS_HOST, port: 6379, intervalSeconds: 30 },
    history: { baseMs: 1, jitterMs: 2, blipRate: 0, outages: [] },
  },
  {
    monitor: {
      name: "Payments (flaky demo)",
      type: "http",
      url: `${SELF_URL}/api/demo/flaky`,
      intervalSeconds: 30,
      retries: 0,
    },
    history: {
      baseMs: 180,
      jitterMs: 150,
      blipRate: 0.004,
      outages: [
        { daysAgo: 75, hour: 18, hours: 4, cause: "Expected status 200-299, got 500" },
        { daysAgo: 33, hour: 11, hours: 1, cause: "Expected status 200-299, got 500" },
        { daysAgo: 3, hour: 16, hours: 2, cause: "Expected status 200-299, got 500" },
      ],
    },
  },
];

async function main() {
  const args = new Set(process.argv.slice(2));
  const { db, close } = createDatabase(requireDatabaseUrl(), { max: 2 });

  try {
    if (args.has("--if-empty")) {
      const [row] = await db.select({ value: count() }).from(users);
      if ((row?.value ?? 0) > 0) {
        console.info("Database already has users, skipping seed");
        return;
      }
    }
    if (args.has("--reset")) {
      await db.delete(users).where(eq(users.email, DEMO_EMAIL));
    }

    const now = new Date();
    const [user] = await db
      .insert(users)
      .values({
        name: "Demo User",
        email: DEMO_EMAIL,
        passwordHash: await hashPassword(DEMO_PASSWORD),
      })
      .returning();
    if (!user) throw new Error("Could not create the demo user");

    const createdIds: string[] = [];
    for (const [index, { monitor, history }] of seedMonitors.entries()) {
      const [created] = await db
        .insert(monitors)
        .values({ ...monitor, userId: user.id, status: "pending" })
        .returning();
      if (!created) throw new Error(`Could not create monitor ${monitor.name}`);
      createdIds.push(created.id);
      if (!history) continue;

      const generated = generateHistory(history, {
        days: 90,
        now,
        seed: 1000 + index,
        isHttp: monitor.type === "http",
      });
      const rows = generated.checks.map((c) => ({ ...c, monitorId: created.id, attempts: 1 }));
      for (let i = 0; i < rows.length; i += 1000) {
        await db.insert(checks).values(rows.slice(i, i + 1000));
      }
      if (generated.incidents.length > 0) {
        await db
          .insert(incidents)
          .values(generated.incidents.map((incident) => ({ ...incident, monitorId: created.id })));
      }
      const last = generated.checks.at(-1);
      if (last) {
        await db
          .update(monitors)
          .set({
            status: last.status,
            lastCheckedAt: last.checkedAt,
            lastResponseTimeMs: last.responseTimeMs,
          })
          .where(eq(monitors.id, created.id));
      }
    }

    const [page] = await db
      .insert(statusPages)
      .values({
        userId: user.id,
        slug: "demo",
        title: "Acme Cloud",
        description: "Live status of the Acme Cloud website, API and infrastructure.",
      })
      .returning();
    if (!page) throw new Error("Could not create the status page");

    await db
      .insert(statusPageMonitors)
      .values(
        createdIds.map((monitorId, position) => ({ statusPageId: page.id, monitorId, position })),
      );

    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    await db.insert(maintenanceWindows).values([
      {
        statusPageId: page.id,
        title: "Database upgrade to PostgreSQL 17",
        description: "Short connection drops are expected while the primary fails over.",
        startsAt: new Date(today - 20 * DAY + 1 * 3600_000),
        endsAt: new Date(today - 20 * DAY + 2 * 3600_000),
      },
      {
        statusPageId: page.id,
        title: "Network maintenance in eu-west",
        description: "Our provider is replacing core switches. No downtime is expected.",
        startsAt: new Date(today + 3 * DAY + 2 * 3600_000),
        endsAt: new Date(today + 3 * DAY + 4 * 3600_000),
      },
    ]);

    await db.insert(alertChannels).values({
      userId: user.id,
      type: "webhook",
      name: "Built-in webhook receiver",
      target: `${SELF_URL}/api/demo/webhook`,
      secret: process.env.DEMO_WEBHOOK_SECRET ?? "demo-signing-key",
    });

    console.info(
      `Seeded ${createdIds.length} monitors for ${DEMO_EMAIL}; status page at /status/demo`,
    );
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
