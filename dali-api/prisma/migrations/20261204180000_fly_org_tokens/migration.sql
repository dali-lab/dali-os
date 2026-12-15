-- AlterTable
ALTER TABLE "Project" ADD COLUMN "flyWholeOrg" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "InfraFlyOrgToken" (
    "orgSlug" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InfraFlyOrgToken_pkey" PRIMARY KEY ("orgSlug")
);
