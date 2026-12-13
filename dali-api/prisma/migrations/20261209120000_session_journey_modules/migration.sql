-- AlterTable
ALTER TABLE "EducationSession" ADD COLUMN     "journeyModuleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
