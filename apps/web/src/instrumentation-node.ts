export async function registerNode() {
  const g = globalThis as unknown as { hiburStarted?: boolean };
  if (g.hiburStarted) return;
  g.hiburStarted = true;

  // 1) Apply database migrations (idempotent) so `docker compose up` needs no manual step.
  const path = await import("node:path");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const { db } = await import("@/server/db");
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
      console.log("✓ database ready");
      break;
    } catch (e) {
      if (attempt === 30) {
        console.error("database migration failed", e);
        break;
      }
      console.log(`waiting for database (${attempt})…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  // 2) Periodically close meetings that reached their plan time limit.
  const { reapExpiredMeetings } = await import("@/server/meetings");
  setInterval(() => {
    reapExpiredMeetings().catch((e) => console.error("reaper failed", e));
  }, 20_000);
}
