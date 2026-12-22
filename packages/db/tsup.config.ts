import { defineConfig } from "tsup";

// Bundles the migrate and seed scripts into self-contained files for the migrate image.
export default defineConfig({
  entry: { migrate: "src/scripts/migrate.ts", seed: "src/scripts/seed.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: [/.*/],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
