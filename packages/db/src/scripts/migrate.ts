import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDatabase, requireDatabaseUrl } from "../client";

/** Finds the drizzle folder both from source (src/scripts) and from the bundle (dist). */
function migrationsFolder(): string {
  if (process.env.MIGRATIONS_DIR) return process.env.MIGRATIONS_DIR;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../drizzle"),
    resolve(here, "../drizzle"),
    resolve(here, "drizzle"),
  ];
  const found = candidates.find((dir) => existsSync(resolve(dir, "meta/_journal.json")));
  if (!found) throw new Error(`Migrations folder not found (looked in ${candidates.join(", ")})`);
  return found;
}

async function waitForDatabase(attempts = 30): Promise<void> {
  for (let i = 1; i <= attempts; i++) {
    const { db, close } = createDatabase(requireDatabaseUrl(), { max: 1 });
    try {
      await db.execute("select 1");
      await close();
      return;
    } catch (error) {
      await close().catch(() => {});
      if (i === attempts) throw error;
      console.info(`Waiting for the database (${i}/${attempts})...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function main() {
  await waitForDatabase();
  const { db, close } = createDatabase(requireDatabaseUrl(), { max: 1 });
  const folder = migrationsFolder();
  console.info(`Applying migrations from ${folder}`);
  await migrate(db, { migrationsFolder: folder });
  await close();
  console.info("Migrations applied");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
