-- AlterTable
ALTER TABLE "PartnerApplication" ADD COLUMN     "sowApprovedAt" TIMESTAMP(3),
ADD COLUMN     "sowApprovedByUserId" TEXT,
ADD COLUMN     "sowApprovedStateHash" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "deploymentUrlPartnerVisible" BOOLEAN NOT NULL DEFAULT false;
