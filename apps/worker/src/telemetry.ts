/**
 * OpenTelemetry tracing, preloaded with `node --import ./dist/telemetry.js` so the
 * instrumentations can hook ioredis and http before the app imports them.
 * Disabled unless OTEL_EXPORTER_OTLP_ENDPOINT is set.
 */
import { register } from "node:module";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { IORedisInstrumentation } from "@opentelemetry/instrumentation-ioredis";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";

declare global {
  var pulseTelemetryShutdown: (() => Promise<void>) | undefined;
}

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT && process.env.OTEL_SDK_DISABLED !== "true") {
  // Lets the instrumentations patch ES modules as well as CommonJS ones.
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? "pulse-worker",
      [ATTR_SERVICE_VERSION]: process.env.APP_VERSION ?? "dev",
    }),
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      // The metrics and health endpoints are scraped constantly; keep them out of traces.
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => /^\/(metrics|healthz|readyz)/.test(req.url ?? ""),
      }),
      new UndiciInstrumentation(),
      new IORedisInstrumentation({ requireParentSpan: true }),
    ],
  });
  sdk.start();
  globalThis.pulseTelemetryShutdown = () => sdk.shutdown();
}

export {};
