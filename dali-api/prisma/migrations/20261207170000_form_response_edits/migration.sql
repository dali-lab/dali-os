-- AlterTable
ALTER TABLE "Form" ADD COLUMN     "rankedChoiceBlocks" JSONB;

-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "editedById" TEXT;

-- CreateTable
CREATE TABLE "FormSubmissionRevision" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submissionId" TEXT NOT NULL,
    "editedById" TEXT,
    "answers" JSONB NOT NULL,

    CONSTRAINT "FormSubmissionRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FormSubmissionRevision_submissionId_createdAt_idx" ON "FormSubmissionRevision"("submissionId", "createdAt");

-- AddForeignKey (NOT VALID so the populated FormSubmission table isn't scanned under lock)
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

ALTER TABLE "FormSubmission" VALIDATE CONSTRAINT "FormSubmission_editedById_fkey";

-- AddForeignKey
ALTER TABLE "FormSubmissionRevision" ADD CONSTRAINT "FormSubmissionRevision_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "FormSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormSubmissionRevision" ADD CONSTRAINT "FormSubmissionRevision_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
