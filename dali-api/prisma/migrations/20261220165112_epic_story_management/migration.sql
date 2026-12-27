-- AlterTable
ALTER TABLE "Epic" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "successMetric" TEXT;

-- AlterTable
ALTER TABLE "UserStory" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "ownerId" TEXT;

-- CreateTable
CREATE TABLE "EpicComment" (
    "id" TEXT NOT NULL,
    "epicId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EpicComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EpicComment_epicId_createdAt_idx" ON "EpicComment"("epicId", "createdAt");

-- CreateIndex
CREATE INDEX "Epic_projectId_archivedAt_idx" ON "Epic"("projectId", "archivedAt");

-- CreateIndex
CREATE INDEX "UserStory_ownerId_idx" ON "UserStory"("ownerId");

-- AddForeignKey (NOT VALID so the populated table isn't scanned under lock)
ALTER TABLE "UserStory" ADD CONSTRAINT "UserStory_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "UserStory" VALIDATE CONSTRAINT "UserStory_ownerId_fkey";

-- AddForeignKey
ALTER TABLE "EpicComment" ADD CONSTRAINT "EpicComment_epicId_fkey" FOREIGN KEY ("epicId") REFERENCES "Epic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EpicComment" ADD CONSTRAINT "EpicComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
