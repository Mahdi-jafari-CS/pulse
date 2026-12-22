// Tracing is preloaded with `node --import ./dist/telemetry.js` (see package.json).
import { startWorker } from "./app";
import { loadConfig } from "./config";
import { createLogger } from "./logger";

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL, { service: "pulse-worker" });
  const worker = await startWorker(config, logger);

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info("Shutting down", { signal });
    const timer = setTimeout(() => {
      logger.error("Shutdown timed out, exiting");
      process.exit(1);
    }, 30_000);
    timer.unref();
    await worker.stop();
    await globalThis.pulseTelemetryShutdown?.();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
