BEGIN;

ALTER TABLE "Participant" ADD COLUMN "accountId" UUID;
CREATE UNIQUE INDEX "Participant_circleId_accountId_key" ON "Participant"("circleId", "accountId");
CREATE INDEX "Participant_accountId_idx" ON "Participant"("accountId");
ALTER TABLE "Participant" ADD CONSTRAINT "Participant_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "OrganizerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
