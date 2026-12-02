import { endpoints, errorCodes, type ApiResult, type Operations } from "@/contracts/santa";

export async function request<K extends keyof Operations>(
  operation: K,
  input: Operations[K]["input"],
  circleId = "",
): Promise<ApiResult<Operations[K]["output"]>> {
  const { method, path } = endpoints[operation];
  try {
    const response = await fetch(path(circleId), {
      method,
      cache: "no-store",
      headers: input === undefined ? undefined : { "Content-Type": "application/json" },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
    const result = await response.json() as ApiResult<Operations[K]["output"]>;
    if (result.ok && response.ok) return result;
    if (!result.ok && errorCodes.includes(result.error?.code)) return result;
  } catch {
    // The same retryable message covers unavailable and invalid responses.
  }
  return { ok: false, error: { code: "INTERNAL_ERROR" } };
}
