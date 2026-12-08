import "dotenv/config";
import { execFileSync } from "node:child_process";
import { Client } from "pg";

/**
 * Wipes the E2E database's `public` schema and applies every migration with
 * `prisma migrate deploy`. Refuses to run unless the database name looks like a test database,
 * so a misconfigured `E2E_DATABASE_URL` can never wipe real data.
 */
export default async function globalSetup(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set (see .env.example).");

  const dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!/(e2e|test)/i.test(dbName) && process.env.E2E_ALLOW_ANY_DATABASE !== "1") {
    throw new Error(`Refusing to reset database "${dbName}": its name must contain "e2e" or "test".`);
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL === url && process.env.E2E_ALLOW_ANY_DATABASE !== "1") {
    throw new Error("E2E_DATABASE_URL must differ from DATABASE_URL.");
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE");
    await client.query("CREATE SCHEMA public");
  } finally {
    await client.end();
  }

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: ["ignore", "pipe", "inherit"],
  });
}
