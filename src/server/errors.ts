import type { ErrorCode } from "@/contracts/santa";

/** A typed, expected failure. Handlers turn it into an `ApiResponse` error envelope. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly fields?: string[],
  ) {
    super(code);
    this.name = "AppError";
  }
}

export const fail = (code: ErrorCode, fields?: string[]): never => {
  throw new AppError(code, fields);
};

/** Prisma unique-constraint violation. */
export const isUniqueViolation = (e: unknown): boolean =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";
