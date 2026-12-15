-- AlterTable
ALTER TABLE "StaffingCycleFormBinding" ADD COLUMN     "otherBidFormIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
