-- AlterTable
ALTER TABLE "Epic" ADD COLUMN     "archivedById" TEXT;

-- AlterTable
ALTER TABLE "UserStory" ADD COLUMN     "archivedById" TEXT;

-- AddForeignKey
ALTER TABLE "Epic" ADD CONSTRAINT "Epic_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStory" ADD CONSTRAINT "UserStory_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
