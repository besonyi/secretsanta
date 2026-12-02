-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "CircleStatus" AS ENUM ('OPEN', 'DRAWN');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "AccessRole" AS ENUM ('organizer', 'participant');

-- CreateTable
CREATE TABLE "Circle" (
    "id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "status" "CircleStatus" NOT NULL DEFAULT 'OPEN',

    CONSTRAINT "Circle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Participant" (
    "id" UUID NOT NULL,
    "circleId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "wish" VARCHAR(1000) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Participant_pkey" PRIMARY KEY ("circleId","id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "tokenHash" CHAR(64) NOT NULL,
    "circleId" UUID NOT NULL,
    "participantId" UUID NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "Access" (
    "tokenHash" CHAR(64) NOT NULL,
    "circleId" UUID NOT NULL,
    "role" "AccessRole" NOT NULL,
    "participantId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Access_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "Exclusion" (
    "circleId" UUID NOT NULL,
    "giverId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,

    CONSTRAINT "Exclusion_pkey" PRIMARY KEY ("circleId","giverId","recipientId")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "circleId" UUID NOT NULL,
    "giverId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("circleId","giverId")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "key" CHAR(64) NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_circleId_participantId_key" ON "Invitation"("circleId", "participantId");

-- CreateIndex
CREATE INDEX "Access_circleId_participantId_idx" ON "Access"("circleId", "participantId");

-- CreateIndex
CREATE INDEX "Exclusion_circleId_recipientId_idx" ON "Exclusion"("circleId", "recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_circleId_recipientId_key" ON "Assignment"("circleId", "recipientId");

-- CreateIndex
CREATE INDEX "RateLimit_expiresAt_idx" ON "RateLimit"("expiresAt");

-- AddForeignKey
ALTER TABLE "Participant" ADD CONSTRAINT "Participant_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_circleId_participantId_fkey" FOREIGN KEY ("circleId", "participantId") REFERENCES "Participant"("circleId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Access" ADD CONSTRAINT "Access_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Access" ADD CONSTRAINT "Access_circleId_participantId_fkey" FOREIGN KEY ("circleId", "participantId") REFERENCES "Participant"("circleId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exclusion" ADD CONSTRAINT "Exclusion_circleId_giverId_fkey" FOREIGN KEY ("circleId", "giverId") REFERENCES "Participant"("circleId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exclusion" ADD CONSTRAINT "Exclusion_circleId_recipientId_fkey" FOREIGN KEY ("circleId", "recipientId") REFERENCES "Participant"("circleId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_circleId_giverId_fkey" FOREIGN KEY ("circleId", "giverId") REFERENCES "Participant"("circleId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_circleId_recipientId_fkey" FOREIGN KEY ("circleId", "recipientId") REFERENCES "Participant"("circleId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "Access" ADD CONSTRAINT "Access_role_scope_check" CHECK (
    ("role" = 'organizer' AND "participantId" IS NULL)
    OR ("role" = 'participant' AND "participantId" IS NOT NULL)
);
ALTER TABLE "Exclusion" ADD CONSTRAINT "Exclusion_distinct_participants_check" CHECK ("giverId" <> "recipientId");
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_distinct_participants_check" CHECK ("giverId" <> "recipientId");
