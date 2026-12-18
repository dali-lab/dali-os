-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "magicPatternsUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "paperUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];
