CREATE TABLE "EmsCancellationReminder" (
  "id" TEXT NOT NULL,
  "offeringId" TEXT NOT NULL,
  "emsReservationId" INTEGER NOT NULL,
  "emsSummaryLink" TEXT,
  "roomName" TEXT NOT NULL,
  "sessionTitle" TEXT NOT NULL,
  "datetime" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmsCancellationReminder_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmsCancellationReminder_offeringId_idx" ON "EmsCancellationReminder"("offeringId");

ALTER TABLE "EmsCancellationReminder" ADD CONSTRAINT "EmsCancellationReminder_offeringId_fkey"
  FOREIGN KEY ("offeringId") REFERENCES "EducationOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;
