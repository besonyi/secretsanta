import type { ApiResponse, HealthDto } from "@/contracts/santa";
import { db } from "./db";

const HEADERS = { "Cache-Control": "no-store" };
const TIMEOUT_MS = 2_000;

/** `SELECT 1` with a short timeout: 200 `{status:"ok"}` (in the envelope) or 503. */
export async function checkHealth(): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db().$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      }),
    ]);
    return Response.json({ ok: true, data: { status: "ok" } } satisfies ApiResponse<HealthDto>, { headers: HEADERS });
  } catch {
    console.error("[health] database check failed");
    return Response.json({ ok: false, error: { code: "INTERNAL" } } satisfies ApiResponse<HealthDto>, { status: 503, headers: HEADERS });
  } finally {
    clearTimeout(timer);
  }
}
