CREATE TYPE "EmsApprovalStatus" AS ENUM ('Confirmed', 'Pending', 'Denied');

CREATE TABLE "EmsBooking" (
  "id" TEXT NOT NULL,
  "educationSessionId" TEXT,
  "emsReservationId" INTEGER NOT NULL,
  "emsSummaryLink" TEXT,
  "emsRoomId" INTEGER NOT NULL,
  "roomName" TEXT NOT NULL,
  "approvalStatus" "EmsApprovalStatus" NOT NULL,
  "bookedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmsBooking_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmsBooking_educationSessionId_key" ON "EmsBooking"("educationSessionId");
CREATE INDEX "EmsBooking_emsReservationId_idx" ON "EmsBooking"("emsReservationId");

ALTER TABLE "EmsBooking" ADD CONSTRAINT "EmsBooking_educationSessionId_fkey"
  FOREIGN KEY ("educationSessionId") REFERENCES "EducationSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmsBooking" ADD CONSTRAINT "EmsBooking_bookedById_fkey"
  FOREIGN KEY ("bookedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
