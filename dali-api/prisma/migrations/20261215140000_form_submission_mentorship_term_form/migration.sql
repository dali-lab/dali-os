-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN     "mentorshipTermFormId" TEXT;

-- CreateIndex
CREATE INDEX "FormSubmission_mentorshipTermFormId_idx" ON "FormSubmission"("mentorshipTermFormId");

-- AddForeignKey
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_mentorshipTermFormId_fkey" FOREIGN KEY ("mentorshipTermFormId") REFERENCES "MentorshipTermForm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: a submission belongs to the term form with the same form whose term started on or before it, latest start first.
UPDATE "FormSubmission" fs
SET "mentorshipTermFormId" = (
  SELECT mtf."id"
  FROM "MentorshipTermForm" mtf
  JOIN "Term" t ON t."id" = mtf."termId"
  WHERE mtf."formId" = fs."formId" AND fs."createdAt" >= t."startDate"
  ORDER BY t."startDate" DESC
  LIMIT 1
)
WHERE fs."userId" IS NOT NULL
  AND fs."staffingCycleId" IS NULL
  AND fs."educationOfferingId" IS NULL
  AND EXISTS (SELECT 1 FROM "MentorshipTermForm" m WHERE m."formId" = fs."formId");
