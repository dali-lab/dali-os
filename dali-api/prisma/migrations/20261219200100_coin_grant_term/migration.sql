-- AlterTable
ALTER TABLE "CoinGrant" ADD COLUMN "term" TEXT;

-- DropIndex
DROP INDEX "CoinGrant_userId_reason_createdAt_idx";

-- CreateIndex
CREATE INDEX "CoinGrant_userId_reason_term_idx" ON "CoinGrant"("userId", "reason", "term");
