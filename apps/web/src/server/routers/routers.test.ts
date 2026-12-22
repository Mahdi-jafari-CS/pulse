import { randomUUID } from "node:crypto";
import { createDatabase, users, type DatabaseHandle } from "@pulse/db";
import type { AlertJobData, SchedulableMonitor } from "@pulse/queue";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Scheduler } from "../scheduler";
import { createCaller } from "./index";

class RecordingScheduler implements Scheduler {
  scheduled: SchedulableMonitor[] = [];
  unscheduled: string[] = [];
  checks: string[] = [];
  alerts: AlertJobData[] = [];
  async schedule(monitor: SchedulableMonitor) {
    this.scheduled.push({
      id: monitor.id,
      intervalSeconds: monitor.intervalSeconds,
      paused: monitor.paused,
    });
  }
  async unschedule(id: string) {
    this.unscheduled.push(id);
  }
  async checkNow(id: string) {
    this.checks.push(id);
  }
  async sendAlert(job: AlertJobData) {
    this.alerts.push(job);
  }
}

async function expectCode(promise: Promise<unknown>, code: TRPCError["code"]) {
  await expect(promise).rejects.toSatisfy((e) => e instanceof TRPCError && e.code === code);
}

describe("tRPC procedures", () => {
  it("rejects unauthenticated calls", async () => {
    const caller = createCaller({
      db: {} as DatabaseHandle["db"],
      userId: null,
      scheduler: new RecordingScheduler(),
    });
    await expectCode(caller.monitors.list(), "UNAUTHORIZED");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("tRPC procedures (integration)", () => {
  let database: DatabaseHandle;
  let scheduler: RecordingScheduler;
  const userIds: string[] = [];

  async function createUser() {
    const [user] = await database.db
      .insert(users)
      .values({ email: `web-${randomUUID()}@pulse.test` })
      .returning();
    userIds.push(user!.id);
    return createCaller({ db: database.db, userId: user!.id, scheduler });
  }

  beforeAll(async () => {
    database = createDatabase(process.env.DATABASE_URL, { max: 2 });
    await migrate(database.db, { migrationsFolder: "../../packages/db/drizzle" });
  });

  beforeEach(() => {
    scheduler = new RecordingScheduler();
  });

  afterAll(async () => {
    for (const id of userIds) await database.db.delete(users).where(eq(users.id, id));
    await database?.close();
  });

  it("creates a monitor, schedules it and queues the first check", async () => {
    const api = await createUser();
    const monitor = await api.monitors.create({
      type: "http",
      name: "API",
      url: "https://api.example.com/health",
      method: "GET",
      expectedStatus: "200-299",
      intervalSeconds: 30,
      timeoutMs: 5000,
      retries: 1,
      paused: false,
    });
    expect(monitor.status).toBe("pending");
    expect(scheduler.scheduled).toEqual([{ id: monitor.id, intervalSeconds: 30, paused: false }]);
    expect(scheduler.checks).toEqual([monitor.id]);

    const list = await api.monitors.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: "API",
      target: "https://api.example.com/health",
      uptime24h: null,
    });

    const overview = await api.monitors.overview();
    expect(overview).toMatchObject({ total: 1, pending: 1, openIncidents: 0 });
  });

  it("validates input with the shared zod schema", async () => {
    const api = await createUser();
    await expectCode(
      api.monitors.create({ type: "http", name: "", url: "not a url" } as never),
      "BAD_REQUEST",
    );
  });

  it("switches a monitor from HTTP to TCP and clears HTTP fields", async () => {
    const api = await createUser();
    const created = await api.monitors.create({
      type: "http",
      name: "Site",
      url: "https://example.com",
      method: "GET",
      expectedStatus: "200-299",
      keyword: "Example",
      intervalSeconds: 60,
      timeoutMs: 10000,
      retries: 2,
      paused: false,
    });
    const updated = await api.monitors.update({
      id: created.id,
      data: {
        type: "tcp",
        name: "DB",
        host: "db.internal",
        port: 5432,
        intervalSeconds: 120,
        timeoutMs: 3000,
        retries: 0,
        paused: false,
      },
    });
    expect(updated).toMatchObject({
      type: "tcp",
      host: "db.internal",
      port: 5432,
      url: null,
      keyword: null,
    });
    expect(scheduler.scheduled.at(-1)).toEqual({
      id: created.id,
      intervalSeconds: 120,
      paused: false,
    });
    expect(scheduler.checks).toContain(created.id);
  });

  it("pauses, resumes and deletes a monitor", async () => {
    const api = await createUser();
    const m = await api.monitors.create({
      type: "tcp",
      name: "Redis",
      host: "redis",
      port: 6379,
      intervalSeconds: 60,
      timeoutMs: 5000,
      retries: 0,
      paused: false,
    });

    const paused = await api.monitors.setPaused({ id: m.id, paused: true });
    expect(paused).toMatchObject({ paused: true, status: "paused" });
    expect(scheduler.scheduled.at(-1)?.paused).toBe(true);
    await expectCode(api.monitors.checkNow({ id: m.id }), "BAD_REQUEST");

    await api.monitors.setPaused({ id: m.id, paused: false });
    await api.monitors.delete({ id: m.id });
    expect(scheduler.unscheduled).toEqual([m.id]);
    await expectCode(api.monitors.byId({ id: m.id }), "NOT_FOUND");
  });

  it("keeps users' data separate", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const m = await alice.monitors.create({
      type: "tcp",
      name: "Private",
      host: "h",
      port: 1,
      intervalSeconds: 60,
      timeoutMs: 5000,
      retries: 0,
      paused: false,
    });

    await expectCode(bob.monitors.byId({ id: m.id }), "NOT_FOUND");
    await expectCode(bob.monitors.delete({ id: m.id }), "NOT_FOUND");
    expect(await bob.monitors.list()).toEqual([]);
    // Bob cannot put Alice's monitor on his status page.
    await expectCode(
      bob.statusPages.create({
        title: "Bob",
        slug: `bob-${randomUUID().slice(0, 8)}`,
        monitorIds: [m.id],
      }),
      "BAD_REQUEST",
    );
  });

  it("manages status pages and maintenance windows", async () => {
    const api = await createUser();
    const m = await api.monitors.create({
      type: "tcp",
      name: "DB",
      host: "db",
      port: 5432,
      intervalSeconds: 60,
      timeoutMs: 5000,
      retries: 0,
      paused: false,
    });
    const slug = `acme-${randomUUID().slice(0, 8)}`;

    const page = await api.statusPages.create({ title: "Acme", slug, monitorIds: [m.id] });
    await expectCode(api.statusPages.create({ title: "Again", slug, monitorIds: [] }), "CONFLICT");

    const list = await api.statusPages.list();
    expect(list).toEqual([expect.objectContaining({ slug, monitorCount: 1 })]);

    const window = await api.statusPages.addMaintenance({
      statusPageId: page.id,
      title: "Upgrade",
      startsAt: new Date(Date.now() + 3600_000),
      endsAt: new Date(Date.now() + 7200_000),
    });
    const detail = await api.statusPages.byId({ id: page.id });
    expect(detail.monitorIds).toEqual([m.id]);
    expect(detail.maintenance.map((w) => w.id)).toEqual([window.id]);

    await api.statusPages.update({
      id: page.id,
      data: { title: "Acme Inc", slug, monitorIds: [] },
    });
    expect((await api.statusPages.byId({ id: page.id })).monitorIds).toEqual([]);

    await api.statusPages.deleteMaintenance({ id: window.id });
    await api.statusPages.delete({ id: page.id });
    expect(await api.statusPages.list()).toEqual([]);
  });

  it("manages alert channels without exposing secrets", async () => {
    const api = await createUser();
    const channel = await api.alerts.create({
      type: "webhook",
      name: "Hook",
      target: "https://hooks.example.com/x",
      secret: "s3cret",
    });
    const [listed] = await api.alerts.list();
    expect(listed).toMatchObject({ id: channel.id, signed: true, enabled: true });
    expect(listed).not.toHaveProperty("secret");

    await expectCode(api.alerts.test({ id: channel.id }), "BAD_REQUEST");
    const m = await api.monitors.create({
      type: "tcp",
      name: "DB",
      host: "db",
      port: 5432,
      intervalSeconds: 60,
      timeoutMs: 5000,
      retries: 0,
      paused: false,
    });
    await api.alerts.test({ id: channel.id });
    expect(scheduler.alerts).toEqual([{ channelId: channel.id, event: "test", monitorId: m.id }]);

    await api.alerts.setEnabled({ id: channel.id, enabled: false });
    expect((await api.alerts.list())[0]?.enabled).toBe(false);
    await api.alerts.delete({ id: channel.id });
    expect(await api.alerts.list()).toEqual([]);
  });
});
