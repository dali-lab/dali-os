-- CreateIndex
CREATE INDEX CONCURRENTLY IF NOT EXISTS "GalleryPost_albumId_feedAt_idx" ON "GalleryPost"("albumId", "feedAt");
