import type { Database } from "@pulse/db";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError, z } from "zod";
import { observeTrpcCall } from "./metrics";
import type { Scheduler } from "./scheduler";

export interface Context {
  db: Database;
  userId: string | null;
  scheduler: Scheduler;
}

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        // Field errors for forms, keyed by input path.
        zodError: error.cause instanceof ZodError ? z.flattenError(error.cause).fieldErrors : null,
      },
    };
  },
});

const timing = t.middleware(async ({ path, type, next }) => {
  const started = performance.now();
  const result = await next();
  observeTrpcCall(
    path,
    type,
    result.ok ? "OK" : result.error.code,
    (performance.now() - started) / 1000,
  );
  return result;
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure.use(timing);

export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.userId) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { ...ctx, userId: ctx.userId } });
});
