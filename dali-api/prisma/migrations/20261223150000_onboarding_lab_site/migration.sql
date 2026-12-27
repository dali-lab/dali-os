-- CreateTable
CREATE TABLE "OnboardingLabSite" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "journeyId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "files" JSONB NOT NULL,

    CONSTRAINT "OnboardingLabSite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnboardingLabSite_userId_idx" ON "OnboardingLabSite"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingLabSite_journeyId_moduleId_userId_key" ON "OnboardingLabSite"("journeyId", "moduleId", "userId");

-- AddForeignKey
ALTER TABLE "OnboardingLabSite" ADD CONSTRAINT "OnboardingLabSite_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "OnboardingJourney"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingLabSite" ADD CONSTRAINT "OnboardingLabSite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

