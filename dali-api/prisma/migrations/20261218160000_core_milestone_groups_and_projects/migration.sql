-- CreateTable
CREATE TABLE "CoreMilestoneGroup" (
    "milestoneId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,

    CONSTRAINT "CoreMilestoneGroup_pkey" PRIMARY KEY ("milestoneId","groupId")
);

-- CreateTable
CREATE TABLE "CoreMilestoneProject" (
    "milestoneId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,

    CONSTRAINT "CoreMilestoneProject_pkey" PRIMARY KEY ("milestoneId","projectId")
);

-- CreateIndex
CREATE INDEX "CoreMilestoneGroup_groupId_idx" ON "CoreMilestoneGroup"("groupId");

-- CreateIndex
CREATE INDEX "CoreMilestoneProject_projectId_idx" ON "CoreMilestoneProject"("projectId");

-- AddForeignKey
ALTER TABLE "CoreMilestoneGroup" ADD CONSTRAINT "CoreMilestoneGroup_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "CoreMilestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoreMilestoneGroup" ADD CONSTRAINT "CoreMilestoneGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "GroupDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoreMilestoneProject" ADD CONSTRAINT "CoreMilestoneProject_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "CoreMilestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoreMilestoneProject" ADD CONSTRAINT "CoreMilestoneProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

