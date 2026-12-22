import { TRPCError } from "@trpc/server";

/** The single row of an INSERT/UPDATE ... RETURNING, or a 500 when it is missing. */
export function first<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined)
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Write returned no row" });
  return row;
}
