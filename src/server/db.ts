import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { __santaPrisma?: PrismaClient };

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/**
 * The process-wide Prisma client, created on first use (so tests can point DATABASE_URL at the
 * test database before anything connects). Kept on globalThis so dev hot reloads reuse it.
 */
export function db(): PrismaClient {
  globalForPrisma.__santaPrisma ??= createClient();
  return globalForPrisma.__santaPrisma;
}

/** Disconnects and forgets the client (tests). */
export async function disconnectDb(): Promise<void> {
  const client = globalForPrisma.__santaPrisma;
  globalForPrisma.__santaPrisma = undefined;
  await client?.$disconnect();
}
