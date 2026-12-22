import { getDb } from "@pulse/db";

export const dynamic = "force-dynamic";

/** Liveness and readiness: the app is healthy when it can reach the database. */
export async function GET() {
  try {
    await getDb().execute("select 1");
    return Response.json({ status: "ok", time: new Date().toISOString() });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
