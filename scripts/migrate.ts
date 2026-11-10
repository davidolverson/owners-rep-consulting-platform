/**
 * Apply pending Drizzle migrations.
 *
 * Run from local shell, never from inside the container — concurrent
 * container boots will race the migration table.
 *
 *   npm run db:migrate
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const db = drizzle(sql);

  console.log("Applying migrations…");
  await migrate(db, { migrationsFolder: "./drizzle/migrations" });
  console.log("Migrations applied.");

  await sql.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
