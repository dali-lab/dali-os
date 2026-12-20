-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "memberClassId" TEXT,
ADD COLUMN     "termId" TEXT;

-- AlterTable
ALTER TABLE "MemberClass" ADD COLUMN     "keptOfferingFingerprint" TEXT;

-- AlterTable
ALTER TABLE "CourseOffering" ADD COLUMN     "courseId" TEXT,
ADD COLUMN     "courseSyncedAt" TIMESTAMP(3),
ADD COLUMN     "crosslistIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "description" TEXT,
ADD COLUMN     "distributives" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "instructors" JSONB,
ADD COLUMN     "level" TEXT,
ADD COLUMN     "prerequisites" TEXT,
ADD COLUMN     "sectionType" TEXT,
ADD COLUMN     "sessions" JSONB,
ADD COLUMN     "shortTitle" TEXT,
ADD COLUMN     "startDate" TIMESTAMP(3),
ADD COLUMN     "worldCulture" TEXT;

-- CreateTable
CREATE TABLE "MemberClassTermOptOut" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberClassTermOptOut_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemberClassTermOptOut_userId_termId_key" ON "MemberClassTermOptOut"("userId", "termId");

-- CreateIndex
CREATE INDEX "Notification_memberClassId_idx" ON "Notification"("memberClassId");

-- CreateIndex
CREATE INDEX "Notification_termId_idx" ON "Notification"("termId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_memberClassId_fkey" FOREIGN KEY ("memberClassId") REFERENCES "MemberClass"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberClassTermOptOut" ADD CONSTRAINT "MemberClassTermOptOut_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberClassTermOptOut" ADD CONSTRAINT "MemberClassTermOptOut_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE CASCADE ON UPDATE CASCADE;

