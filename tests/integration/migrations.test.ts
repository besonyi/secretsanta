import { TEST_DATABASE_URL } from "./helpers/env";
import { readFileSync } from "node:fs";
import { Client as PgClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { db, disconnectDb } from "@/server/db";
import { dropSchema, migrateDeploy, migrateDeployFirst, migrationNames, schemaDrift } from "./helpers/db";

afterAll(async () => {
  await disconnectDb();
});

/** Runs a multi-statement SQL file (the simple query protocol allows several statements). */
async function runSqlFile(path: URL): Promise<void> {
  const pg = new PgClient({ connectionString: TEST_DATABASE_URL });
  await pg.connect();
  try {
    await pg.query(readFileSync(path, "utf8"));
  } finally {
    await pg.end();
  }
}

describe("migrations", () => {
  it("apply cleanly to an empty database and create the schema with its constraints", async () => {
    await dropSchema();
    const before = await db().$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = 'public'`;
    expect(Number(before[0].n)).toBe(0);

    const out = migrateDeploy();
    expect(out).toMatch(/applied|No pending migrations/i);

    const tables = await db().$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`;
    expect(tables.map((t) => t.table_name).sort()).toEqual(
      ["Account", "Assignment", "Circle", "Exclusion", "Participant", "RestoreLink", "Session", "_prisma_migrations"].sort(),
    );

    const indexes = await db().$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
    expect(indexes.map((i) => i.indexname)).toEqual(
      expect.arrayContaining([
        "Account_nicknameKey_key",
        "Circle_joinLinkToken_key",
        "Participant_circleId_accountId_key",
        "Participant_one_organizer_per_circle",
        "RestoreLink_tokenHash_key",
        "Assignment_circleId_giverId_key",
        "Assignment_circleId_recipientId_key",
      ]),
    );

    // Re-running is a no-op, and the migrated database matches schema.prisma.
    expect(migrateDeploy()).toMatch(/No pending migrations/i);
    expect(schemaDrift()).not.toMatch(/ALTER|CREATE|DROP/);
  });

  it("enforces one organizer per circle, one participant per account per circle and the token shape", async () => {
    const a = await db().account.create({ data: { nickname: "dbcheck", nicknameKey: "dbcheck", passwordHash: "x" } });
    const b = await db().account.create({ data: { nickname: "dbcheck2", nicknameKey: "dbcheck2", passwordHash: "x" } });
    const token = "T".repeat(43);
    const circle = await db().circle.create({ data: { name: "c", joinLinkToken: token } });
    const p = { circleId: circle.id, displayName: "d", wishlist: "w" };
    await db().participant.create({ data: { ...p, accountId: a.id, isOrganizer: true } });
    await expect(db().participant.create({ data: { ...p, accountId: b.id, isOrganizer: true } })).rejects.toThrow();
    await expect(db().participant.create({ data: { ...p, accountId: a.id } })).rejects.toThrow();
    // Join link tokens are unique and 43 base64url chars.
    await expect(db().circle.create({ data: { name: "dup", joinLinkToken: token } })).rejects.toThrow();
    await expect(db().circle.create({ data: { name: "bad", joinLinkToken: "short" } })).rejects.toThrow();

    await db().circle.delete({ where: { id: circle.id } });
    expect(await db().participant.count({ where: { circleId: circle.id } })).toBe(0);
    await db().account.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });

  it("shared_join_link applies to a database populated under the previous schema", async () => {
    const names = migrationNames();
    const target = names.findIndex((n) => n.endsWith("_shared_join_link"));
    expect(target).toBeGreaterThan(0);

    await dropSchema();
    expect(migrateDeployFirst(target)).toMatch(/applied/i);
    await runSqlFile(new URL("./fixtures/old-schema-seed.sql", import.meta.url));
    expect(migrateDeploy()).toMatch(/applied/i);

    // INVITED places are gone, with their exclusions and invites.
    const participants = await db().participant.findMany({ orderBy: { id: "asc" } });
    expect(participants.map((p) => p.id)).toEqual(
      ["p_drawn_bob", "p_drawn_cat", "p_drawn_org", "p_open_ann", "p_open_org", "p_solo_org"].sort(),
    );
    const ann = participants.find((p) => p.id === "p_open_ann")!;
    expect(ann).toMatchObject({ accountId: "acc_ann", displayName: "Ann", wishlist: "ann wish", isOrganizer: false });
    // createdAt now carries the old joinedAt.
    expect(ann.createdAt.toISOString()).toBe("2026-11-03T12:00:00.000Z");
    expect(Object.keys(ann).sort()).toEqual(["accountId", "circleId", "createdAt", "displayName", "id", "isOrganizer", "wishlist"]);

    const exclusions = await db().exclusion.findMany({ orderBy: { id: "asc" } });
    expect(exclusions.map((e) => e.id)).toEqual(["e3", "e4"]);

    // JOIN invites are gone; REISSUE invites survive as restore links, state intact.
    const links = await db().restoreLink.findMany({ orderBy: { id: "asc" } });
    expect(links.map((l) => [l.id, l.participantId, l.tokenHash, l.usedAt !== null])).toEqual([
      ["i_ann_reissue", "p_open_ann", "hash_ann_reissue", false],
      ["i_cat_reissue", "p_drawn_cat", "hash_cat_reissue", true],
    ]);

    // Drawn circle and its assignments untouched.
    expect(await db().assignment.count({ where: { circleId: "c_drawn" } })).toBe(3);
    expect(await db().circle.findUniqueOrThrow({ where: { id: "c_drawn" } })).toMatchObject({ state: "DRAWN" });

    // Every circle got a distinct, well-formed, active join link.
    const circles = await db().circle.findMany();
    expect(circles).toHaveLength(3);
    for (const c of circles) {
      expect(c.joinLinkToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(c.joinLinkActive).toBe(true);
    }
    expect(new Set(circles.map((c) => c.joinLinkToken)).size).toBe(3);

    // The dead types are gone.
    const types = await db().$queryRaw<{ typname: string }[]>`
      SELECT typname FROM pg_type WHERE typname IN ('ParticipantStatus', 'InviteKind')`;
    expect(types).toEqual([]);

    expect(migrateDeploy()).toMatch(/No pending migrations/i);
    // Leave an empty, fully migrated database for the next test files.
    await db().$executeRawUnsafe(
      `TRUNCATE "Assignment", "Exclusion", "RestoreLink", "Participant", "Circle", "Session", "Account" CASCADE`,
    );
  });
});
