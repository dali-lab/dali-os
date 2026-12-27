-- CreateEnum
CREATE TYPE "BookingLinkKind" AS ENUM ('OneOnOne', 'OfficeHours');

-- CreateEnum
CREATE TYPE "BookingAudience" AS ENUM ('AnyoneWithLink', 'MembersOnly');

-- CreateEnum
CREATE TYPE "BookingLocationKind" AS ENUM ('Meet', 'InPerson', 'Phone');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('Held', 'Confirmed', 'Cancelled');

-- CreateEnum
CREATE TYPE "BookingCanceller" AS ENUM ('Guest', 'Host');

-- AlterTable
ALTER TABLE "OutboundMessage" ADD COLUMN     "replyTo" TEXT;

-- CreateTable
CREATE TABLE "BookingLink" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "previousSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "BookingLinkKind" NOT NULL DEFAULT 'OneOnOne',
    "durations" INTEGER[],
    "seats" INTEGER NOT NULL DEFAULT 1,
    "locationKind" "BookingLocationKind" NOT NULL DEFAULT 'Meet',
    "locationText" TEXT,
    "roomId" TEXT,
    "useWorkingHours" BOOLEAN NOT NULL DEFAULT true,
    "windows" JSONB NOT NULL DEFAULT '[]',
    "minNoticeMin" INTEGER NOT NULL DEFAULT 1440,
    "maxDaysAhead" INTEGER NOT NULL DEFAULT 60,
    "bufferMin" INTEGER NOT NULL DEFAULT 15,
    "dailyCap" INTEGER,
    "audience" "BookingAudience" NOT NULL DEFAULT 'AnyoneWithLink',
    "listed" BOOLEAN NOT NULL DEFAULT false,
    "artSalt" TEXT,
    "pausedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "scheduledMeetingId" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "guestName" TEXT NOT NULL,
    "guestEmail" TEXT NOT NULL,
    "guestUserId" TEXT,
    "note" TEXT,
    "timezone" TEXT NOT NULL,
    "ip" TEXT,
    "status" "BookingStatus" NOT NULL DEFAULT 'Held',
    "heldUntil" TIMESTAMP(3),
    "codeHash" TEXT,
    "codeExpiresAt" TIMESTAMP(3),
    "codeAttempts" INTEGER NOT NULL DEFAULT 0,
    "codeSends" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" TIMESTAMP(3),
    "manageTokenHash" TEXT,
    "cancelledBy" "BookingCanceller",
    "cancelNote" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingLink_ownerId_deletedAt_idx" ON "BookingLink"("ownerId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BookingLink_ownerId_slug_key" ON "BookingLink"("ownerId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_manageTokenHash_key" ON "Booking"("manageTokenHash");

-- CreateIndex
CREATE INDEX "Booking_linkId_startTime_idx" ON "Booking"("linkId", "startTime");

-- CreateIndex
CREATE INDEX "Booking_guestEmail_linkId_status_idx" ON "Booking"("guestEmail", "linkId", "status");

-- CreateIndex
CREATE INDEX "Booking_ip_createdAt_idx" ON "Booking"("ip", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_status_heldUntil_idx" ON "Booking"("status", "heldUntil");

-- CreateIndex
CREATE INDEX "Booking_scheduledMeetingId_idx" ON "Booking"("scheduledMeetingId");

-- CreateIndex
CREATE INDEX "Booking_guestUserId_idx" ON "Booking"("guestUserId");

-- AddForeignKey
ALTER TABLE "BookingLink" ADD CONSTRAINT "BookingLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "BookingLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_scheduledMeetingId_fkey" FOREIGN KEY ("scheduledMeetingId") REFERENCES "ScheduledMeeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_guestUserId_fkey" FOREIGN KEY ("guestUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

