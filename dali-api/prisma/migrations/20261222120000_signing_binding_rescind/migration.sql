-- AlterEnum
ALTER TYPE "PartnerActivityType" ADD VALUE 'ContractWithdrawn';

-- AlterTable
ALTER TABLE "SigningBinding" ADD COLUMN     "rescindCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rescindNote" TEXT,
ADD COLUMN     "rescindedAt" TIMESTAMP(3);
