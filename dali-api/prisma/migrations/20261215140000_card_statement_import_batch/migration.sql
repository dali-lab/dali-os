-- AlterTable
ALTER TABLE "CardStatementCharge" ADD COLUMN     "importBatchId" TEXT;

-- CreateIndex
CREATE INDEX "CardStatementCharge_cardId_importBatchId_idx" ON "CardStatementCharge"("cardId", "importBatchId");
