/*
  Warnings:

  - You are about to drop the column `status` on the `Epic` table. All the data in the column will be lost.
  - You are about to drop the column `status` on the `UserStory` table. All the data in the column will be lost.

  Epic and story status is computed from tasks; statusOverride keeps a deliberate
  terminal status. The two UPDATEs repeat the 20261201120000_product_tracking
  backfill for rows changed since, and only fill an empty override.
*/
UPDATE "Epic" SET "statusOverride" = 'Cancelled'
WHERE "status" = 'Cancelled' AND "statusOverride" IS NULL;

UPDATE "Epic" e SET "statusOverride" = 'Done'
WHERE e."status" = 'Done'
  AND e."statusOverride" IS NULL
  AND EXISTS (
    SELECT 1 FROM "Task" t
    WHERE t."status" NOT IN ('Done', 'Cancelled')
      AND (t."epicId" = e."id" OR t."storyId" IN (SELECT s."id" FROM "UserStory" s WHERE s."epicId" = e."id"))
  );

UPDATE "UserStory" s SET "statusOverride" = 'Done'
WHERE s."status" = 'Done'
  AND s."statusOverride" IS NULL
  AND EXISTS (
    SELECT 1 FROM "Task" t
    WHERE t."storyId" = s."id" AND t."status" NOT IN ('Done', 'Cancelled')
  );

-- AlterTable
ALTER TABLE "Epic" DROP COLUMN "status";

-- AlterTable
ALTER TABLE "UserStory" DROP COLUMN "status";

-- DropEnum
DROP TYPE "EpicStatus";

-- DropEnum
DROP TYPE "UserStoryStatus";
