-- CreateTable
CREATE TABLE "HiringFeedbackRequest" (
    "id" TEXT NOT NULL,
    "domainApplicationId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "answeredById" TEXT,

    CONSTRAINT "HiringFeedbackRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HiringFeedbackRequest_domainApplicationId_key" ON "HiringFeedbackRequest"("domainApplicationId");

-- CreateIndex
CREATE INDEX "HiringFeedbackRequest_answeredById_idx" ON "HiringFeedbackRequest"("answeredById");

-- AddForeignKey
ALTER TABLE "HiringFeedbackRequest" ADD CONSTRAINT "HiringFeedbackRequest_domainApplicationId_fkey" FOREIGN KEY ("domainApplicationId") REFERENCES "DomainApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiringFeedbackRequest" ADD CONSTRAINT "HiringFeedbackRequest_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

