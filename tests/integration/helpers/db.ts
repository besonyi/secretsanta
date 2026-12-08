import { TEST_DATABASE_URL } from "./env";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "@/server/db";
import { resetRateLimits } from "@/server/rate-limit";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MIGRATIONS = join(ROOT, "prisma", "migrations");

function prisma(args: string[]): string {
  return execFileSync("npx", ["prisma", ...args], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** `prisma migrate deploy` against the test database only. */
export function migrateDeploy(): string {
  return prisma(["migrate", "deploy"]);
}

/** SQL needed to bring the test database to `schema.prisma` (empty when migrations match it). */
export function schemaDrift(): string {
  return prisma(["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script"]);
}

/** Migration directory names, oldest first. */
export const migrationNames = (): string[] =>
  readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

/**
 * `prisma migrate deploy` of only the first `count` migrations, as an older release would have
 * run it: copies them into a temporary folder with its own Prisma config.
 */
export function migrateDeployFirst(count: number): string {
  const dir = mkdtempSync(join(tmpdir(), "santa-migrations-"));
  try {
    const migrations = join(dir, "migrations");
    cpSync(join(MIGRATIONS, "migration_lock.toml"), join(migrations, "migration_lock.toml"));
    for (const name of migrationNames().slice(0, count)) cpSync(join(MIGRATIONS, name), join(migrations, name), { recursive: true });
    const config = join(dir, "prisma.config.mjs");
    writeFileSync(
      config,
      `export default ${JSON.stringify({
        schema: join(ROOT, "prisma", "schema.prisma"),
        migrations: { path: migrations },
        datasource: { url: TEST_DATABASE_URL },
      })};\n`,
    );
    return prisma(["migrate", "deploy", "--config", config]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Drops everything in the test database's public schema (the "empty database" state). */
export async function dropSchema(): Promise<void> {
  await db().$executeRawUnsafe(`DROP SCHEMA IF EXISTS public CASCADE`);
  await db().$executeRawUnsafe(`CREATE SCHEMA public`);
}

const TABLES = ["Assignment", "Exclusion", "RestoreLink", "Participant", "Circle", "Session", "Account"];

/** Empties every table and the in-memory rate limiter between tests. */
export async function resetData(): Promise<void> {
  await db().$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
  resetRateLimits();
}
