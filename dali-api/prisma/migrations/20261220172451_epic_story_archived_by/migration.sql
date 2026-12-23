-- AlterTable
ALTER TABLE "Epic" ADD COLUMN     "archivedById" TEXT;

-- AlterTable
ALTER TABLE "UserStory" ADD COLUMN     "archivedById" TEXT;

-- AddForeignKey (NOT VALID so the populated table isn't scanned under lock)
ALTER TABLE "Epic" ADD CONSTRAINT "Epic_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "Epic" VALIDATE CONSTRAINT "Epic_archivedById_fkey";

-- AddForeignKey (NOT VALID so the populated table isn't scanned under lock)
ALTER TABLE "UserStory" ADD CONSTRAINT "UserStory_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "UserStory" VALIDATE CONSTRAINT "UserStory_archivedById_fkey";
