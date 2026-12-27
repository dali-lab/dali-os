-- Gallery image embeddings for similar photos and search by content.
--
-- Additive only: the extension, then two nullable columns on GalleryPost. The
-- gallery-embed job fills them in the background; a null embedding just means
-- the photo isn't searchable by content yet. No vector index: an exact scan is
-- fast below about 10k rows.

CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "GalleryPost" ADD COLUMN     "embedding" vector(768),
ADD COLUMN     "embeddingModel" TEXT;
