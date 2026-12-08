-- ADR 0003: one shared join link per circle instead of personal invites.
-- Applies to a database holding data from the previous schema:
--   * INVITED participants (places nobody took) go, with their exclusions and invites;
--   * JOIN invites go; REISSUE invites become restore links (table renamed, rows kept);
--   * every circle gets a fresh random join link token, active.

-- 1. Drop the CHECK constraints that refer to the status column.
ALTER TABLE "Participant" DROP CONSTRAINT "Participant_organizer_joined_check";
ALTER TABLE "Participant" DROP CONSTRAINT "Participant_joined_has_account_check";

-- 2. Places nobody took. Exclusions and invites cascade too, but say it explicitly.
DELETE FROM "Exclusion"
WHERE "giverId" IN (SELECT "id" FROM "Participant" WHERE "status" = 'INVITED')
   OR "recipientId" IN (SELECT "id" FROM "Participant" WHERE "status" = 'INVITED');
DELETE FROM "Invite" WHERE "participantId" IN (SELECT "id" FROM "Participant" WHERE "status" = 'INVITED');
DELETE FROM "Assignment"
WHERE "giverId" IN (SELECT "id" FROM "Participant" WHERE "status" = 'INVITED')
   OR "recipientId" IN (SELECT "id" FROM "Participant" WHERE "status" = 'INVITED');
DELETE FROM "Participant" WHERE "status" = 'INVITED';

-- 3. Joined participants: createdAt now means "joined at"; the joined fields become required.
UPDATE "Participant" SET "createdAt" = "joinedAt" WHERE "joinedAt" IS NOT NULL;
-- Defensive: a joined row always had these, but never fail the deploy over a stray NULL.
UPDATE "Participant" p SET "displayName" = a."nickname"
FROM "Account" a WHERE p."accountId" = a."id" AND p."displayName" IS NULL;
UPDATE "Participant" SET "wishlist" = '' WHERE "wishlist" IS NULL;

ALTER TABLE "Participant" DROP COLUMN "inviteLabel",
DROP COLUMN "joinedAt",
DROP COLUMN "status",
ALTER COLUMN "accountId" SET NOT NULL,
ALTER COLUMN "displayName" SET NOT NULL,
ALTER COLUMN "wishlist" SET NOT NULL;

DROP TYPE "ParticipantStatus";

-- 4. Invites: JOIN invites have no successor; REISSUE invites are restore links.
DELETE FROM "Invite" WHERE "kind" = 'JOIN';
ALTER TABLE "Invite" DROP COLUMN "kind";
DROP TYPE "InviteKind";

ALTER TABLE "Invite" RENAME TO "RestoreLink";
ALTER TABLE "RestoreLink" RENAME CONSTRAINT "Invite_pkey" TO "RestoreLink_pkey";
ALTER TABLE "RestoreLink" RENAME CONSTRAINT "Invite_participantId_fkey" TO "RestoreLink_participantId_fkey";
ALTER INDEX "Invite_tokenHash_key" RENAME TO "RestoreLink_tokenHash_key";
ALTER INDEX "Invite_participantId_idx" RENAME TO "RestoreLink_participantId_idx";

-- 5. The join link. Existing circles get a random token: 32 bytes (SHA-256 of two random UUIDs,
--    built-ins only), base64url without padding = 43 chars, the same shape the app generates.
ALTER TABLE "Circle" ADD COLUMN "joinLinkActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "joinLinkToken" TEXT;

UPDATE "Circle" SET "joinLinkToken" = rtrim(
  translate(encode(sha256(gen_random_uuid()::text::bytea || gen_random_uuid()::text::bytea), 'base64'), '+/', '-_'),
  '='
);

ALTER TABLE "Circle" ALTER COLUMN "joinLinkToken" SET NOT NULL;
CREATE UNIQUE INDEX "Circle_joinLinkToken_key" ON "Circle"("joinLinkToken");
ALTER TABLE "Circle" ADD CONSTRAINT "Circle_joinLinkToken_format_check" CHECK ("joinLinkToken" ~ '^[A-Za-z0-9_-]{43}$');
