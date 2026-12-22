import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDatabase, type DatabaseHandle } from "../client";
import { users } from "../schema";

export const hasDatabase = Boolean(process.env.DATABASE_URL);

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../../drizzle");

/** Connects to DATABASE_URL, applies migrations and creates a throwaway user. */
export async function setupTestDatabase(): Promise<
  DatabaseHandle & { userId: string; cleanup: () => Promise<void> }
> {
  const handle = createDatabase(process.env.DATABASE_URL, { max: 4 });
  await migrate(handle.db, { migrationsFolder });
  const [user] = await handle.db
    .insert(users)
    .values({ email: `test-${randomUUID()}@pulse.test`, name: "Test" })
    .returning();
  if (!user) throw new Error("Could not create test user");
  return {
    ...handle,
    userId: user.id,
    cleanup: async () => {
      await handle.db.delete(users).where(eq(users.id, user.id));
      await handle.close();
    },
  };
}
