import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";

// Next.js creates spans for requests, rendering and fetch on its own; this exports them.
const sdk = new NodeSDK({
  resource: resourceFromAttributes({
    [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? "pulse-web",
    [ATTR_SERVICE_VERSION]: process.env.APP_VERSION ?? "dev",
  }),
  traceExporter: new OTLPTraceExporter(),
});

sdk.start();
