import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & { prisma?: PrismaClient };
let productionClient: PrismaClient | undefined;

function connect() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 1500 }),
  });
}

export function database() {
  if (process.env.NODE_ENV === "production") return productionClient ??= connect();
  return globalForPrisma.prisma ??= connect();
}
