// Applies SQL migrations from ./drizzle on startup. Safe to run repeatedly.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// Hosted databases (Neon) also give a direct, non-pooled address: better for migrations
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "postgres://hibur:hibur@localhost:5432/hibur";

// Vercel, before a database is connected: build the site anyway (it shows an error until then)
if (process.env.VERCEL && !process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) {
  console.warn("⚠ No database connected yet (Storage → Neon), skipping migrations. Redeploy after connecting it.");
  process.exit(0);
}

for (let attempt = 1; ; attempt++) {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: path.join(here, "..", "drizzle") });
    await client.end();
    console.log("✓ database migrations applied");
    break;
  } catch (e) {
    await client.end().catch(() => {});
    if (attempt >= 30) throw e;
    console.log(`waiting for database (${attempt})…`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
