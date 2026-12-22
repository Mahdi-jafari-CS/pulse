import { webMetrics } from "@/server/metrics";

export const dynamic = "force-dynamic";

/** Prometheus scrape endpoint for the web app. */
export async function GET() {
  const { registry } = webMetrics();
  return new Response(await registry.metrics(), {
    headers: { "content-type": registry.contentType },
  });
}
