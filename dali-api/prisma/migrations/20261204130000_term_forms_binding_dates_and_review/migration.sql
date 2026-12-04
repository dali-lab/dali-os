-- AlterTable
ALTER TABLE "StaffingCycleFormBinding" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "expectedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "openedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT;

-- AddForeignKey
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
