-- CreateTable
CREATE TABLE "PixelBoardItem" (
    "id" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "text" TEXT,
    "sticker" TEXT,
    "color" TEXT,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PixelBoardItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PixelBoardItem_boardId_createdAt_idx" ON "PixelBoardItem"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "PixelBoardItem_authorId_idx" ON "PixelBoardItem"("authorId");

-- AddForeignKey
ALTER TABLE "PixelBoardItem" ADD CONSTRAINT "PixelBoardItem_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PixelBoardItem" ADD CONSTRAINT "PixelBoardItem_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

