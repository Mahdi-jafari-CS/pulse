import { defineConfig } from "tsup";

// Workspace packages are bundled in; third-party packages stay external so that
// OpenTelemetry can instrument them. `telemetry` is preloaded with `node --import`.
export default defineConfig({
  entry: ["src/index.ts", "src/telemetry.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [/^@pulse\//],
});
