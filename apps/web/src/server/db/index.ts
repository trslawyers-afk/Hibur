import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { env } from "@/server/env";

const globalForDb = globalThis as unknown as { pgClient?: ReturnType<typeof postgres> };

// Serverless (Vercel): few connections per instance, and no prepared statements because the
// hosted database is reached through a connection pooler (PgBouncer) that does not keep them.
const serverless = !!process.env.VERCEL;
const client =
  globalForDb.pgClient ??
  postgres(env.DATABASE_URL, { max: serverless ? 2 : 10, prepare: !serverless, onnotice: () => {} });
if (process.env.NODE_ENV !== "production") globalForDb.pgClient = client;

export const db = drizzle(client, { schema });
export { schema };
