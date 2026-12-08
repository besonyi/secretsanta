import type { z } from "zod";
import type { ApiError } from "@/contracts/santa";

export type FieldErrors = Partial<Record<string, true>>;

/** Validates with a contract schema; on failure returns the names of the offending top-level fields. */
export function validate<S extends z.ZodType>(
  schema: S,
  value: unknown,
): { ok: true; data: z.infer<S> } | { ok: false; fields: FieldErrors } {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  const fields: FieldErrors = {};
  for (const issue of result.error.issues) {
    const name = issue.path[0];
    if (typeof name === "string") fields[name] = true;
  }
  return { ok: false, fields };
}

/** Turns a server `VALIDATION` error into highlighted fields. */
export function fieldsFromError(error: ApiError): FieldErrors {
  const fields: FieldErrors = {};
  if (error.code === "VALIDATION") for (const f of error.fields ?? []) fields[f] = true;
  return fields;
}
