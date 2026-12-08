import { createHash, randomBytes } from "node:crypto";
import { TOKEN_BYTES } from "@/contracts/santa";

/** 32 CSPRNG bytes, base64url (43 chars). */
export const newToken = (): string => randomBytes(TOKEN_BYTES).toString("base64url");

/** Only this hash is ever stored. */
export const hashToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

export const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * 86_400_000);
