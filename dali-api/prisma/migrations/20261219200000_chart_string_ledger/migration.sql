-- AlterTable
ALTER TABLE "ProjectChartString" ADD COLUMN "ledgerStatus" TEXT,
ADD COLUMN "ledgerCheckedAt" TIMESTAMP(3),
ADD COLUMN "ledgerSummary" JSONB;

-- AlterTable
ALTER TABLE "ExpenseCategory" ADD COLUMN "ledgerStatus" TEXT,
ADD COLUMN "ledgerCheckedAt" TIMESTAMP(3),
ADD COLUMN "ledgerSummary" JSONB;
