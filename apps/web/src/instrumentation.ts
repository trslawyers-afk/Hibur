export async function register() {
  // On Vercel there is no long-running server: migrations run during the build and periodic
  // jobs run from /api/cron/maintenance (see vercel.json)
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.VERCEL) {
    const { registerNode } = await import("./instrumentation-node");
    await registerNode();
  }
}
