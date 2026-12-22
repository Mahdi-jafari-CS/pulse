export const dynamic = "force-dynamic";

/**
 * A deliberately unreliable endpoint for the demo "Payments" monitor: it fails
 * for the first 2 minutes of every 10, so incidents open and resolve on their own.
 */
export function GET() {
  const minute = new Date().getUTCMinutes();
  if (minute % 10 < 2) {
    return Response.json(
      { status: "error", message: "Upstream payment provider timeout" },
      { status: 500 },
    );
  }
  return Response.json({ status: "ok" });
}
