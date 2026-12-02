BEGIN;

CREATE TABLE "OrganizerAccount" (
    "id" UUID NOT NULL,
    "username" VARCHAR(32) NOT NULL,
    "passwordHash" VARCHAR(97) NOT NULL,
    CONSTRAINT "OrganizerAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrganizerSession" (
    "tokenHash" CHAR(64) NOT NULL,
    "organizerId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrganizerSession_pkey" PRIMARY KEY ("tokenHash")
);

ALTER TABLE "Circle" ADD COLUMN "organizerId" UUID;

CREATE UNIQUE INDEX "OrganizerAccount_username_key" ON "OrganizerAccount"("username");
CREATE INDEX "OrganizerSession_organizerId_idx" ON "OrganizerSession"("organizerId");
CREATE INDEX "Circle_organizerId_idx" ON "Circle"("organizerId");

ALTER TABLE "OrganizerSession" ADD CONSTRAINT "OrganizerSession_organizerId_fkey"
    FOREIGN KEY ("organizerId") REFERENCES "OrganizerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Circle" ADD CONSTRAINT "Circle_organizerId_fkey"
    FOREIGN KEY ("organizerId") REFERENCES "OrganizerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
