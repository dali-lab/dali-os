-- AlterTable
ALTER TABLE "WorkExperience" ALTER COLUMN "startDate" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "alumniConfirmedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
