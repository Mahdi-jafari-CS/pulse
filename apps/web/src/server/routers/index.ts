import { listIncidents } from "@pulse/db";
import { z } from "zod";
import { createCallerFactory, protectedProcedure, router } from "../trpc";
import { alertsRouter } from "./alerts";
import { monitorsRouter } from "./monitors";
import { statusPagesRouter } from "./status-pages";

const incidentsRouter = router({
  list: protectedProcedure
    .input(
      z
        .object({
          status: z.enum(["all", "open", "resolved"]).default("all"),
          limit: z.number().int().min(1).max(200).default(100),
        })
        .default({ status: "all", limit: 100 }),
    )
    .query(async ({ ctx, input }) => {
      const rows = await listIncidents(ctx.db, { userId: ctx.userId, limit: input.limit });
      if (input.status === "open") return rows.filter((r) => !r.resolvedAt);
      if (input.status === "resolved") return rows.filter((r) => r.resolvedAt);
      return rows;
    }),
});

export const appRouter = router({
  monitors: monitorsRouter,
  incidents: incidentsRouter,
  statusPages: statusPagesRouter,
  alerts: alertsRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
