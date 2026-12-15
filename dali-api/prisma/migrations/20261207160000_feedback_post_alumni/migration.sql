-- AlterTable
ALTER TABLE "FeedbackPost" ADD COLUMN "alumni" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "FeedbackPost_alumni_createdAt_idx" ON "FeedbackPost"("alumni", "createdAt");
