-- AlterTable
ALTER TABLE "PixelBoardItem" ALTER COLUMN "boardId" DROP NOT NULL,
ADD COLUMN     "npcId" TEXT;

-- CreateIndex
CREATE INDEX "PixelBoardItem_npcId_createdAt_idx" ON "PixelBoardItem"("npcId", "createdAt");

-- Every item sits on exactly one board.
ALTER TABLE "PixelBoardItem" ADD CONSTRAINT "PixelBoardItem_one_board" CHECK (("boardId" IS NULL) <> ("npcId" IS NULL));
