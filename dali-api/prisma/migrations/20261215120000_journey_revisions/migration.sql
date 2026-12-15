-- CreateTable
CREATE TABLE "OnboardingJourneyRevision" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "journeyId" TEXT NOT NULL,
    "authorId" TEXT,
    "kind" TEXT NOT NULL,
    "versionNumber" INTEGER,
    "content" JSONB NOT NULL,

    CONSTRAINT "OnboardingJourneyRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnboardingJourneyRevision_journeyId_createdAt_idx" ON "OnboardingJourneyRevision"("journeyId", "createdAt");

-- AddForeignKey
ALTER TABLE "OnboardingJourneyRevision" ADD CONSTRAINT "OnboardingJourneyRevision_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "OnboardingJourney"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingJourneyRevision" ADD CONSTRAINT "OnboardingJourneyRevision_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
