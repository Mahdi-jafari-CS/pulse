import { maintenanceInputSchema, statusPageInputSchema } from "@pulse/core";
import {
  maintenanceWindows,
  monitors,
  statusPageMonitors,
  statusPages,
  type Database,
} from "@pulse/db";
import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { first } from "../first";
import { protectedProcedure, router } from "../trpc";

const idInput = z.object({ id: z.uuid() });

async function findOwnedPage(db: Database, userId: string, id: string) {
  const page = await db.query.statusPages.findFirst({
    where: and(eq(statusPages.id, id), eq(statusPages.userId, userId)),
  });
  if (!page) throw new TRPCError({ code: "NOT_FOUND", message: "Status page not found" });
  return page;
}

/** Only the user's own monitors can be shown on their pages. */
async function assertOwnsMonitors(db: Database, userId: string, monitorIds: string[]) {
  if (monitorIds.length === 0) return;
  const [row] = await db
    .select({ value: count() })
    .from(monitors)
    .where(and(eq(monitors.userId, userId), inArray(monitors.id, monitorIds)));
  if ((row?.value ?? 0) !== new Set(monitorIds).size) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown monitor" });
  }
}

async function assertSlugAvailable(db: Database, slug: string, exceptId?: string) {
  const existing = await db.query.statusPages.findFirst({ where: eq(statusPages.slug, slug) });
  if (existing && existing.id !== exceptId) {
    throw new TRPCError({ code: "CONFLICT", message: `The address /status/${slug} is taken` });
  }
}

async function replaceMonitors(db: Database, pageId: string, monitorIds: string[]) {
  await db.delete(statusPageMonitors).where(eq(statusPageMonitors.statusPageId, pageId));
  const unique = [...new Set(monitorIds)];
  if (unique.length > 0) {
    await db
      .insert(statusPageMonitors)
      .values(unique.map((monitorId, position) => ({ statusPageId: pageId, monitorId, position })));
  }
}

export const statusPagesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({
        id: statusPages.id,
        slug: statusPages.slug,
        title: statusPages.title,
        description: statusPages.description,
        createdAt: statusPages.createdAt,
        monitorCount: count(statusPageMonitors.monitorId),
      })
      .from(statusPages)
      .leftJoin(statusPageMonitors, eq(statusPageMonitors.statusPageId, statusPages.id))
      .where(eq(statusPages.userId, ctx.userId))
      .groupBy(statusPages.id)
      .orderBy(asc(statusPages.title));
  }),

  byId: protectedProcedure.input(idInput).query(async ({ ctx, input }) => {
    const page = await findOwnedPage(ctx.db, ctx.userId, input.id);
    const [selected, maintenance] = await Promise.all([
      ctx.db
        .select({ monitorId: statusPageMonitors.monitorId })
        .from(statusPageMonitors)
        .where(eq(statusPageMonitors.statusPageId, page.id))
        .orderBy(asc(statusPageMonitors.position)),
      ctx.db
        .select()
        .from(maintenanceWindows)
        .where(eq(maintenanceWindows.statusPageId, page.id))
        .orderBy(desc(maintenanceWindows.startsAt)),
    ]);
    return { ...page, monitorIds: selected.map((s) => s.monitorId), maintenance };
  }),

  create: protectedProcedure.input(statusPageInputSchema).mutation(async ({ ctx, input }) => {
    await assertSlugAvailable(ctx.db, input.slug);
    await assertOwnsMonitors(ctx.db, ctx.userId, input.monitorIds);
    const page = first(
      await ctx.db
        .insert(statusPages)
        .values({
          userId: ctx.userId,
          slug: input.slug,
          title: input.title,
          description: input.description ?? null,
        })
        .returning(),
    );
    await replaceMonitors(ctx.db, page.id, input.monitorIds);
    return page;
  }),

  update: protectedProcedure
    .input(z.object({ id: z.uuid(), data: statusPageInputSchema }))
    .mutation(async ({ ctx, input }) => {
      await findOwnedPage(ctx.db, ctx.userId, input.id);
      await assertSlugAvailable(ctx.db, input.data.slug, input.id);
      await assertOwnsMonitors(ctx.db, ctx.userId, input.data.monitorIds);
      const page = first(
        await ctx.db
          .update(statusPages)
          .set({
            slug: input.data.slug,
            title: input.data.title,
            description: input.data.description ?? null,
          })
          .where(eq(statusPages.id, input.id))
          .returning(),
      );
      await replaceMonitors(ctx.db, input.id, input.data.monitorIds);
      return page;
    }),

  delete: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    await findOwnedPage(ctx.db, ctx.userId, input.id);
    await ctx.db.delete(statusPages).where(eq(statusPages.id, input.id));
    return { id: input.id };
  }),

  addMaintenance: protectedProcedure
    .input(maintenanceInputSchema)
    .mutation(async ({ ctx, input }) => {
      await findOwnedPage(ctx.db, ctx.userId, input.statusPageId);
      return first(
        await ctx.db
          .insert(maintenanceWindows)
          .values({ ...input, description: input.description ?? null })
          .returning(),
      );
    }),

  deleteMaintenance: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const window = await ctx.db.query.maintenanceWindows.findFirst({
      where: eq(maintenanceWindows.id, input.id),
    });
    if (!window) throw new TRPCError({ code: "NOT_FOUND" });
    await findOwnedPage(ctx.db, ctx.userId, window.statusPageId);
    await ctx.db.delete(maintenanceWindows).where(eq(maintenanceWindows.id, input.id));
    return { id: input.id };
  }),
});
