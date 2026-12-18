-- CreateTable
CREATE TABLE "CoreMilestoneChecklistItem" (
    "id" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoreMilestoneChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoreMilestoneCheck" (
    "itemId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoreMilestoneCheck_pkey" PRIMARY KEY ("itemId","projectId")
);

-- CreateIndex
CREATE INDEX "CoreMilestoneChecklistItem_milestoneId_position_idx" ON "CoreMilestoneChecklistItem"("milestoneId", "position");

-- CreateIndex
CREATE INDEX "CoreMilestoneCheck_projectId_idx" ON "CoreMilestoneCheck"("projectId");

-- AddForeignKey
ALTER TABLE "CoreMilestoneChecklistItem" ADD CONSTRAINT "CoreMilestoneChecklistItem_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "CoreMilestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoreMilestoneCheck" ADD CONSTRAINT "CoreMilestoneCheck_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CoreMilestoneChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoreMilestoneCheck" ADD CONSTRAINT "CoreMilestoneCheck_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

