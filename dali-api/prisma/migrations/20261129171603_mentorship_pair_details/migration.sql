-- CreateTable
CREATE TABLE "MentorshipPairDetails" (
    "id" TEXT NOT NULL,
    "mentorUserId" TEXT NOT NULL,
    "menteeUserId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "oneOnOneWeekday" INTEGER,
    "oneOnOneMinute" INTEGER,
    "oneOnOneTimeZone" TEXT,
    "sharedPageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MentorshipPairDetails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MentorshipGoal" (
    "id" TEXT NOT NULL,
    "detailsId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3),
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MentorshipGoal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MentorshipPairDetails_sharedPageId_key" ON "MentorshipPairDetails"("sharedPageId");

-- CreateIndex
CREATE INDEX "MentorshipPairDetails_menteeUserId_termId_idx" ON "MentorshipPairDetails"("menteeUserId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "MentorshipPairDetails_mentorUserId_menteeUserId_termId_key" ON "MentorshipPairDetails"("mentorUserId", "menteeUserId", "termId");

-- CreateIndex
CREATE INDEX "MentorshipGoal_detailsId_idx" ON "MentorshipGoal"("detailsId");

-- AddForeignKey
ALTER TABLE "MentorshipGoal" ADD CONSTRAINT "MentorshipGoal_detailsId_fkey" FOREIGN KEY ("detailsId") REFERENCES "MentorshipPairDetails"("id") ON DELETE CASCADE ON UPDATE CASCADE;
