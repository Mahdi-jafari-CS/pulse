import { SIGNATURE_HEADER, verifySignature } from "@pulse/core/signing";

export const dynamic = "force-dynamic";

/**
 * A built-in webhook receiver for the demo alert channel. It verifies the
 * signature and logs the alert, so alerts can be seen without an external service.
 */
export async function POST(request: Request) {
  const body = await request.text();
  const secret = process.env.DEMO_WEBHOOK_SECRET ?? "demo-signing-key";
  const signature = request.headers.get(SIGNATURE_HEADER);
  if (signature && !verifySignature(secret, body, signature)) {
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }
  try {
    const payload = JSON.parse(body) as { event?: string; summary?: string };
    console.info(`[demo webhook] ${payload.event ?? "unknown"}: ${payload.summary ?? ""}`);
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  return Response.json({ received: true, verified: Boolean(signature) });
}
