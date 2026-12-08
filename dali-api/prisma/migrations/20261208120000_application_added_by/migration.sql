-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "addedById" TEXT;

-- AddForeignKey (NOT VALID so the populated Application table isn't scanned under lock)
ALTER TABLE "Application" ADD CONSTRAINT "Application_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "Application" VALIDATE CONSTRAINT "Application_addedById_fkey";
