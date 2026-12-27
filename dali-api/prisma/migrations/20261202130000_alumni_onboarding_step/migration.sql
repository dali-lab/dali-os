-- AlterTable
ALTER TABLE "User" ADD COLUMN "alumniOnboardingStep" TEXT;

-- AlterTable
ALTER TABLE "PixelAvatar" ADD COLUMN "skippedFields" TEXT[] DEFAULT ARRAY[]::TEXT[];
