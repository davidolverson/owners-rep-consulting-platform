import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

/**
 * Lazy singleton. The Postgres client and Drizzle wrapper are created on
 * first access so `next build` and `next lint` don't crash when DATABASE_URL
 * is unset (e.g. during CI without the secret, or during the very first
 * build of a fresh Coolify deploy).
 *
 * In a long-lived Node container this still resolves to one shared pool,
 * which is what we want.
 */

type Schema = typeof schema;
type DbInstance = PostgresJsDatabase<Schema>;

declare global {
  var __acmeDb: DbInstance | undefined;
  var __acmePgClient: ReturnType<typeof postgres> | undefined;
}

function createDb(): DbInstance {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is required. Set it in .env.local (dev) or Coolify env (prod).",
    );
  }

  const client = postgres(process.env.DATABASE_URL, {
    prepare: false,
    max: 10,
  });
  globalThis.__acmePgClient = client;

  return drizzle(client, { schema });
}

export const db: DbInstance = new Proxy({} as DbInstance, {
  get(_target, prop) {
    if (!globalThis.__acmeDb) {
      globalThis.__acmeDb = createDb();
    }
    const target = globalThis.__acmeDb;
    const value = (target as unknown as Record<PropertyKey, unknown>)[prop];
    return typeof value === "function" ? value.bind(target) : value;
  },
});

export type DB = DbInstance;
export { schema };
