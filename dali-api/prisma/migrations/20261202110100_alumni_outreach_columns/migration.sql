-- AlterTable
ALTER TABLE "Epic" ADD COLUMN "communityEventId" TEXT,
ADD COLUMN "scheduledMeetingId" TEXT,
ADD COLUMN "ownerId" TEXT;

-- AlterTable
ALTER TABLE "UserStory" ADD COLUMN "slots" INTEGER;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN "alumId" TEXT,
ADD COLUMN "lastContactedAt" TIMESTAMP(3),
ADD COLUMN "nudgedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Epic_communityEventId_idx" ON "Epic"("communityEventId");

-- CreateIndex
CREATE INDEX "Epic_scheduledMeetingId_idx" ON "Epic"("scheduledMeetingId");

-- CreateIndex
CREATE INDEX "Epic_ownerId_idx" ON "Epic"("ownerId");

-- CreateIndex
CREATE INDEX "Task_alumId_idx" ON "Task"("alumId");

-- AddForeignKey
ALTER TABLE "Epic" ADD CONSTRAINT "Epic_communityEventId_fkey" FOREIGN KEY ("communityEventId") REFERENCES "CommunityEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Epic" ADD CONSTRAINT "Epic_scheduledMeetingId_fkey" FOREIGN KEY ("scheduledMeetingId") REFERENCES "ScheduledMeeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Epic" ADD CONSTRAINT "Epic_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_alumId_fkey" FOREIGN KEY ("alumId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One open card per alum per role (partial index; Prisma cannot express it)
CREATE UNIQUE INDEX "Task_one_open_card_per_alum_role" ON "Task" ("storyId", "alumId") WHERE "alumId" IS NOT NULL AND "status" <> 'Cancelled' AND "archivedAt" IS NULL;

-- At most one hidden alumni outreach board project
CREATE UNIQUE INDEX "Project_one_alumni_board" ON "Project" ("kind") WHERE "kind" = 'AlumniOutreach';
