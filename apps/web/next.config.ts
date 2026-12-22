import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // Trace files from the monorepo root so workspace packages end up in the standalone build.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: ["@pulse/core", "@pulse/db", "@pulse/queue"],
  // Loaded at runtime with require() so BullMQ can read its Lua scripts and OpenTelemetry can patch them.
  serverExternalPackages: [
    "bullmq",
    "ioredis",
    "postgres",
    "prom-client",
    "bcryptjs",
    "@opentelemetry/sdk-node",
  ],
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: false,
};

export default config;
