-- CreateTable
CREATE TABLE "MentorshipFormAssignment" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "termId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "MentorshipFormAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MentorshipFormAssignment_termId_idx" ON "MentorshipFormAssignment"("termId");

-- CreateIndex
CREATE INDEX "MentorshipFormAssignment_formId_idx" ON "MentorshipFormAssignment"("formId");

-- CreateIndex
CREATE UNIQUE INDEX "MentorshipFormAssignment_termId_formId_week_key" ON "MentorshipFormAssignment"("termId", "formId", "week");

-- AddForeignKey
ALTER TABLE "MentorshipFormAssignment" ADD CONSTRAINT "MentorshipFormAssignment_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MentorshipFormAssignment" ADD CONSTRAINT "MentorshipFormAssignment_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

