import "./helpers/env";
import { afterAll, describe, expect, it } from "vitest";
import { db, disconnectDb } from "@/server/db";
import { dropSchema, migrateDeploy } from "./helpers/db";

afterAll(async () => {
  await disconnectDb();
});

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
    expect(tables.map((t) => t.table_name)).toEqual(
      expect.arrayContaining(["Account", "Assignment", "Circle", "Exclusion", "Invite", "Participant", "Session", "_prisma_migrations"]),
    );

    const indexes = await db().$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
    expect(indexes.map((i) => i.indexname)).toEqual(
      expect.arrayContaining([
        "Account_nicknameKey_key",
        "Participant_circleId_accountId_key",
        "Participant_one_organizer_per_circle",
        "Assignment_circleId_giverId_key",
        "Assignment_circleId_recipientId_key",
      ]),
    );

    // Re-running is a no-op.
    expect(migrateDeploy()).toMatch(/No pending migrations/i);
  });

  it("enforces one organizer per circle and one participant per account per circle in the database", async () => {
    const a = await db().account.create({ data: { nickname: "dbcheck", nicknameKey: "dbcheck", passwordHash: "x" } });
    const b = await db().account.create({ data: { nickname: "dbcheck2", nicknameKey: "dbcheck2", passwordHash: "x" } });
    const circle = await db().circle.create({ data: { name: "c" } });
    await db().participant.create({ data: { circleId: circle.id, status: "JOINED", accountId: a.id, isOrganizer: true } });
    await expect(
      db().participant.create({ data: { circleId: circle.id, status: "JOINED", accountId: b.id, isOrganizer: true } }),
    ).rejects.toThrow();
    await expect(db().participant.create({ data: { circleId: circle.id, status: "JOINED", accountId: a.id } })).rejects.toThrow();
    // A joined participant must have an account; an invited one must not.
    await expect(db().participant.create({ data: { circleId: circle.id, status: "JOINED" } })).rejects.toThrow();

    await db().circle.delete({ where: { id: circle.id } });
    expect(await db().participant.count({ where: { circleId: circle.id } })).toBe(0);
    await db().account.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });
});
