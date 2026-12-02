import { database } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await database().$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '500ms'`;
      await tx.$queryRaw`SELECT 1`;
    }, { maxWait: 750, timeout: 750 });
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers });
  }
}
