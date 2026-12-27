-- AlterTable
ALTER TABLE "PartnerOrg" ALTER COLUMN "showcaseConsent" SET DEFAULT true;

UPDATE "PartnerOrg" SET "showcaseConsent" = true;
