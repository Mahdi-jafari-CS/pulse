// Tracing is preloaded with `node --import ./dist/telemetry.js` (see package.json).
import { startWorker, type PulseWorker } from "./app";
import { loadConfig, type Config } from "./config";
import { createLogger, type Logger } from "./logger";

/**
 * Starts the worker, retrying while dependencies come up (for example while the
 * migration job is still running after a deploy) instead of crash-looping.
 */
async function startWithRetry(config: Config, logger: Logger, attempts = 40): Promise<PulseWorker> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await startWorker(config, logger);
    } catch (error) {
      if (attempt >= attempts) throw error;
      logger.warn("Dependencies not ready, retrying", {
        attempt,
        error: error instanceof Error ? error.message : String(error),
      });
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * attempt, 5000)));
    }
  }
}

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL, { service: "pulse-worker" });
  const worker = await startWithRetry(config, logger);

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
