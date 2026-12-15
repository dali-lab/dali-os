-- AlterTable
ALTER TABLE "GalleryPost" ADD COLUMN     "albumId" TEXT;

-- CreateTable
CREATE TABLE "GalleryAlbum" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "createdById" TEXT,
    "coverPostId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GalleryAlbum_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GalleryAlbum_coverPostId_key" ON "GalleryAlbum"("coverPostId");

-- CreateIndex
CREATE INDEX "GalleryAlbum_createdAt_idx" ON "GalleryAlbum"("createdAt");

-- AddForeignKey
ALTER TABLE "GalleryAlbum" ADD CONSTRAINT "GalleryAlbum_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GalleryAlbum" ADD CONSTRAINT "GalleryAlbum_coverPostId_fkey" FOREIGN KEY ("coverPostId") REFERENCES "GalleryPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey (NOT VALID so the populated GalleryPost table isn't scanned under lock)
ALTER TABLE "GalleryPost" ADD CONSTRAINT "GalleryPost_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "GalleryAlbum"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "GalleryPost" VALIDATE CONSTRAINT "GalleryPost_albumId_fkey";
