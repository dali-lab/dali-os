-- CreateEnum
CREATE TYPE "SprintAnchor" AS ENUM ('Monday', 'Weekday', 'Meeting', 'None');

-- AlterTable
ALTER TABLE "CoreMilestone" ADD COLUMN     "showOnProjects" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "sprintAnchor" "SprintAnchor" NOT NULL DEFAULT 'Monday',
ADD COLUMN     "sprintMeetingId" TEXT,
ADD COLUMN     "sprintWeekday" INTEGER;

-- AlterTable
ALTER TABLE "Epic" ADD COLUMN     "statusOverride" "TaskStatus";

-- AlterTable
ALTER TABLE "UserStory" ADD COLUMN     "checklist" JSONB,
ADD COLUMN     "statusOverride" "TaskStatus";

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "carriedAt" TIMESTAMP(3),
ADD COLUMN     "carryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "dueAtDefault" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "offeringId" TEXT,
ADD COLUMN     "sprintStartsOn" DATE;

-- CreateTable
CREATE TABLE "StoryComment" (
    "id" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoryComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoryComment_storyId_createdAt_idx" ON "StoryComment"("storyId", "createdAt");

-- CreateIndex
CREATE INDEX "Task_projectId_status_sprintStartsOn_idx" ON "Task"("projectId", "status", "sprintStartsOn");

-- CreateIndex
CREATE INDEX "Task_offeringId_idx" ON "Task"("offeringId");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_sprintMeetingId_fkey" FOREIGN KEY ("sprintMeetingId") REFERENCES "ScheduledMeeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoryComment" ADD CONSTRAINT "StoryComment_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "UserStory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoryComment" ADD CONSTRAINT "StoryComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "EducationOffering"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Epic and story status is computed from tasks. The override keeps only a
-- deliberate terminal status the tasks would not produce: a cancelled epic, or a
-- Done epic or story that still has open work under it.
UPDATE "Epic" SET "statusOverride" = 'Cancelled' WHERE "status" = 'Cancelled';

UPDATE "Epic" e SET "statusOverride" = 'Done'
WHERE e."status" = 'Done'
  AND EXISTS (
    SELECT 1 FROM "Task" t
    WHERE t."status" NOT IN ('Done', 'Cancelled')
      AND (t."epicId" = e."id" OR t."storyId" IN (SELECT s."id" FROM "UserStory" s WHERE s."epicId" = e."id"))
  );

UPDATE "UserStory" s SET "statusOverride" = 'Done'
WHERE s."status" = 'Done'
  AND EXISTS (
    SELECT 1 FROM "Task" t
    WHERE t."storyId" = s."id" AND t."status" NOT IN ('Done', 'Cancelled')
  );

-- Done tasks get their completion time from the status history (which only goes
-- back to the task_status_change migration), else from the last edit.
UPDATE "Task" t SET "completedAt" = COALESCE(
  (SELECT MAX(c."changedAt") FROM "TaskStatusChange" c WHERE c."taskId" = t."id" AND c."toStatus" = 'Done'),
  t."updatedAt"
)
WHERE t."status" = 'Done' AND t."completedAt" IS NULL;

-- completedAt follows status on every write path (routes, MCP, jobs, the GitHub
-- webhook, scripts). A value supplied explicitly on INSERT, or changed in the
-- same UPDATE, is kept. TaskStatusChange and its trigger are untouched.
CREATE FUNCTION "set_task_completed_at"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" = 'Done' AND NEW."completedAt" IS NULL THEN
      NEW."completedAt" := clock_timestamp() AT TIME ZONE 'UTC';
    END IF;
  ELSIF NEW."status" IS DISTINCT FROM OLD."status" AND NEW."completedAt" IS NOT DISTINCT FROM OLD."completedAt" THEN
    IF NEW."status" = 'Done' THEN
      NEW."completedAt" := clock_timestamp() AT TIME ZONE 'UTC';
    ELSE
      NEW."completedAt" := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Task_completed_at"
BEFORE INSERT OR UPDATE OF "status" ON "Task"
FOR EACH ROW
EXECUTE FUNCTION "set_task_completed_at"();
