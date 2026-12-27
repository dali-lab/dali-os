-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN     "mentorshipTermId" TEXT;

-- CreateIndex
CREATE INDEX "FormSubmission_formId_mentorshipTermId_idx" ON "FormSubmission"("formId", "mentorshipTermId");

-- AddForeignKey
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_mentorshipTermId_fkey" FOREIGN KEY ("mentorshipTermId") REFERENCES "Term"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "FormSubmission" VALIDATE CONSTRAINT "FormSubmission_mentorshipTermId_fkey";

UPDATE "FormSubmission" fs
SET "mentorshipTermId" = pick."termId"
FROM (
  SELECT DISTINCT ON (s."id") s."id" AS "submissionId", t."id" AS "termId"
  FROM "FormSubmission" s
  JOIN "MentorshipTermForm" mtf ON mtf."formId" = s."formId"
  JOIN "Term" t ON t."id" = mtf."termId"
  WHERE s."userId" IS NOT NULL
    AND s."staffingCycleId" IS NULL
    AND s."educationOfferingId" IS NULL
    AND t."startDate" <= s."createdAt"
  ORDER BY s."id", t."startDate" DESC, t."id"
) pick
WHERE fs."id" = pick."submissionId";
