/**
 * Must be imported before anything touches the database: points DATABASE_URL at the test
 * database. Integration tests never use the development database.
 */
import "dotenv/config";

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) throw new Error("TEST_DATABASE_URL must be set for integration tests");
const original = process.env.SANTA_ORIGINAL_DATABASE_URL ?? process.env.DATABASE_URL;
if (original && original !== testUrl) process.env.SANTA_ORIGINAL_DATABASE_URL = original;
if (process.env.SANTA_ORIGINAL_DATABASE_URL === testUrl) {
  throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");
}
process.env.DATABASE_URL = testUrl;
process.env.APP_ORIGIN ??= "http://localhost:3000";

export const TEST_DATABASE_URL = testUrl;
export const APP_ORIGIN = process.env.APP_ORIGIN;
