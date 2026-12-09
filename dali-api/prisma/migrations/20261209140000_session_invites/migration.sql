-- AlterTable
ALTER TABLE "EducationSession" ADD COLUMN     "inviteEventId" TEXT,
ADD COLUMN     "inviteSignature" TEXT;

-- CreateTable
CREATE TABLE "EducationInviteCancellation" (
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EducationInviteCancellation_pkey" PRIMARY KEY ("eventId")
);
