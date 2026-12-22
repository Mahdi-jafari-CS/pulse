import { alertChannelInputSchema } from "@pulse/core";
import { alertChannels, monitors, type Database } from "@pulse/db";
import { TRPCError } from "@trpc/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { first } from "../first";
import { protectedProcedure, router } from "../trpc";

const idInput = z.object({ id: z.uuid() });

async function findOwnedChannel(db: Database, userId: string, id: string) {
  const channel = await db.query.alertChannels.findFirst({
    where: and(eq(alertChannels.id, id), eq(alertChannels.userId, userId)),
  });
  if (!channel) throw new TRPCError({ code: "NOT_FOUND", message: "Alert channel not found" });
  return channel;
}

export const alertsRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(alertChannels)
      .where(eq(alertChannels.userId, ctx.userId))
      .orderBy(asc(alertChannels.createdAt));
    // The signing secret is write-only: only say whether one is set.
    return rows.map(({ secret, ...channel }) => ({ ...channel, signed: Boolean(secret) }));
  }),

  create: protectedProcedure.input(alertChannelInputSchema).mutation(async ({ ctx, input }) => {
    return first(
      await ctx.db
        .insert(alertChannels)
        .values({
          userId: ctx.userId,
          type: input.type,
          name: input.name,
          target: input.target,
          secret: input.type === "webhook" ? (input.secret ?? null) : null,
        })
        .returning({ id: alertChannels.id }),
    );
  }),

  setEnabled: protectedProcedure
    .input(idInput.extend({ enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await findOwnedChannel(ctx.db, ctx.userId, input.id);
      await ctx.db
        .update(alertChannels)
        .set({ enabled: input.enabled })
        .where(eq(alertChannels.id, input.id));
      return { id: input.id, enabled: input.enabled };
    }),

  delete: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    await findOwnedChannel(ctx.db, ctx.userId, input.id);
    await ctx.db.delete(alertChannels).where(eq(alertChannels.id, input.id));
    return { id: input.id };
  }),

  /** Queues a test alert through the worker, using the user's first monitor as context. */
  test: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const channel = await findOwnedChannel(ctx.db, ctx.userId, input.id);
    const monitor = await ctx.db.query.monitors.findFirst({
      where: eq(monitors.userId, ctx.userId),
      orderBy: asc(monitors.createdAt),
    });
    if (!monitor) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Create a monitor before sending a test alert",
      });
    }
    await ctx.scheduler.sendAlert({ channelId: channel.id, event: "test", monitorId: monitor.id });
    return { queued: true };
  }),
});
