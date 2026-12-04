-- AlterTable
ALTER TABLE "EducationOffering" ADD COLUMN     "journeyId" TEXT;

-- AlterTable
ALTER TABLE "OnboardingJourney" ADD COLUMN     "publicizedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OnboardingJourneyProgress" ADD COLUMN     "versionId" TEXT;

-- CreateTable
CREATE TABLE "OnboardingJourneyVersion" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "journeyId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,

    CONSTRAINT "OnboardingJourneyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingJourneyVersion_journeyId_number_key" ON "OnboardingJourneyVersion"("journeyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EducationOffering_journeyId_key" ON "EducationOffering"("journeyId");

-- AddForeignKey
ALTER TABLE "EducationOffering" ADD CONSTRAINT "EducationOffering_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "OnboardingJourney"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingJourneyVersion" ADD CONSTRAINT "OnboardingJourneyVersion_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "OnboardingJourney"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingJourneyProgress" ADD CONSTRAINT "OnboardingJourneyProgress_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "OnboardingJourneyVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

