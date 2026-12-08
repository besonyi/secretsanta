import "./env";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { disconnectDb } from "@/server/db";
import { migrateDeploy, resetData } from "./db";

/** Migrated test database, emptied before each test. */
export function withTestDb(): void {
  beforeAll(() => {
    migrateDeploy();
  });
  beforeEach(async () => {
    await resetData();
  });
  afterAll(async () => {
    await disconnectDb();
  });
}
