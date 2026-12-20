-- Backfill sessions saved without an end time to one hour after they start.
UPDATE "EducationSession" SET "endsAt" = "datetime" + INTERVAL '60 minutes' WHERE "endsAt" IS NULL;

-- AlterTable
ALTER TABLE "EducationSession" ALTER COLUMN "endsAt" SET NOT NULL;
