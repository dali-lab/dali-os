-- AlterTable
ALTER TABLE "CollabDocumentVersion" ADD COLUMN     "sources" TEXT[] DEFAULT ARRAY[]::TEXT[];
