import type { ErrorCode } from "@/contracts/santa";

export class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
