// Cloudflare Pages Functions entry point. Read-only connectivity check.
export async function onRequestGet({ env }) {
  const probe = async (binding, check) => {
    if (!binding) return "missing";
    try {
      await check(binding);
      return "ok";
    } catch {
      return "error";
    }
  };

  const [db, videos] = await Promise.all([
    probe(env.DB, async (binding) => {
      const row = await binding.prepare("SELECT 1 AS ok").first();
      if (row?.ok !== 1) throw new Error("D1 health check failed");
    }),
    probe(env.VIDEOS, async (binding) => {
      // HEAD can succeed even when the probe object does not exist.
      // Do not create objects, enumerate files, or expose private bucket contents.
      await binding.head("__healthcheck__/probe");
    }),
  ]);

  const ready = db === "ok" && videos === "ok";

  return Response.json(
    { status: ready ? "ok" : "pending", db, videos },
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
