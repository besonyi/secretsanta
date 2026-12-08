import { TEST_DATABASE_URL } from "./env";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { db } from "@/server/db";
import { resetRateLimits } from "@/server/rate-limit";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `prisma migrate deploy` against the test database only. */
export function migrateDeploy(): string {
  return execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Drops everything in the test database's public schema (the "empty database" state). */
export async function dropSchema(): Promise<void> {
  await db().$executeRawUnsafe(`DROP SCHEMA IF EXISTS public CASCADE`);
  await db().$executeRawUnsafe(`CREATE SCHEMA public`);
}

const TABLES = ["Assignment", "Exclusion", "Invite", "Participant", "Circle", "Session", "Account"];

/** Empties every table and the in-memory rate limiter between tests. */
export async function resetData(): Promise<void> {
  await db().$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
  resetRateLimits();
}
