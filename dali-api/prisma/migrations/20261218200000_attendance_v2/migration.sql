-- CreateEnum
CREATE TYPE "MeetingAttendanceStatus" AS ENUM ('Here', 'Absent', 'Excused');

-- CreateEnum
CREATE TYPE "MeetingAttendanceSource" AS ENUM ('SelfCheckIn', 'Marker', 'Scan', 'System');

-- CreateEnum
CREATE TYPE "ExcuseRequestState" AS ENUM ('Pending', 'Approved', 'Declined', 'Withdrawn');

-- AlterEnum
ALTER TYPE "MeetingReminderKind" ADD VALUE 'AttendancePrompt';
ALTER TYPE "MeetingReminderKind" ADD VALUE 'CheckInClose';
ALTER TYPE "MeetingReminderKind" ADD VALUE 'WrapUp';
ALTER TYPE "MeetingReminderKind" ADD VALUE 'WrapUpNextDay';
ALTER TYPE "MeetingReminderKind" ADD VALUE 'MarkedAbsent';

-- AlterTable
ALTER TABLE "MeetingAttendance" ADD COLUMN     "arrivedAt" TIMESTAMP(3),
ADD COLUMN     "checkedInAt" TIMESTAMP(3),
ADD COLUMN     "late" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "source" "MeetingAttendanceSource",
ADD COLUMN     "status" "MeetingAttendanceStatus";

-- AlterTable
ALTER TABLE "MeetingReminderLog" ADD COLUMN     "claimedByUserId" TEXT;

-- AlterTable
ALTER TABLE "ScheduledMeeting" ADD COLUMN     "optionalUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "selfCheckInSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "MeetingAttendanceChange" (
    "id" TEXT NOT NULL,
    "scheduledMeetingId" TEXT NOT NULL,
    "occurrenceStart" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "fromStatus" "MeetingAttendanceStatus",
    "toStatus" "MeetingAttendanceStatus",
    "fromLate" BOOLEAN NOT NULL DEFAULT false,
    "toLate" BOOLEAN NOT NULL DEFAULT false,
    "arrivedAt" TIMESTAMP(3),
    "fromNote" TEXT,
    "toNote" TEXT,
    "reason" TEXT,
    "actorUserId" TEXT,
    "source" "MeetingAttendanceSource" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingAttendanceChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingExcuseRequest" (
    "id" TEXT NOT NULL,
    "scheduledMeetingId" TEXT NOT NULL,
    "occurrenceStart" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "state" "ExcuseRequestState" NOT NULL DEFAULT 'Pending',
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingExcuseRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MeetingAttendanceChange_scheduledMeetingId_occurrenceStart_idx" ON "MeetingAttendanceChange"("scheduledMeetingId", "occurrenceStart");

-- CreateIndex
CREATE INDEX "MeetingAttendanceChange_userId_idx" ON "MeetingAttendanceChange"("userId");

-- CreateIndex
CREATE INDEX "MeetingExcuseRequest_scheduledMeetingId_occurrenceStart_idx" ON "MeetingExcuseRequest"("scheduledMeetingId", "occurrenceStart");

-- CreateIndex
CREATE INDEX "MeetingExcuseRequest_userId_idx" ON "MeetingExcuseRequest"("userId");

-- AddForeignKey
ALTER TABLE "MeetingExcuseRequest" ADD CONSTRAINT "MeetingExcuseRequest_scheduledMeetingId_fkey" FOREIGN KEY ("scheduledMeetingId") REFERENCES "ScheduledMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingExcuseRequest" ADD CONSTRAINT "MeetingExcuseRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- At most one pending "Can't make it" request per person and occurrence (partial index; Prisma cannot express it)
CREATE UNIQUE INDEX "MeetingExcuseRequest_one_pending" ON "MeetingExcuseRequest"("scheduledMeetingId", "occurrenceStart", "userId") WHERE "state" = 'Pending';

-- present mirrors status = Here. Added NOT VALID, then validated after the backfill.
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_present_mirrors_status"
  CHECK ("present" = ("status" IS NOT DISTINCT FROM 'Here')) NOT VALID;

-- Backfill: present rows become Here. Only self-recorded rows (self check-in, room display, own pass) get a check-in time.
-- Unchecked rows stay Not marked, and nobody is Late retroactively.
UPDATE "MeetingAttendance"
SET "status" = 'Here',
    "checkedInAt" = CASE WHEN "markedByUserId" = "userId" THEN "markedAt" ELSE NULL END
WHERE "present" = true;

ALTER TABLE "MeetingAttendance" VALIDATE CONSTRAINT "MeetingAttendance_present_mirrors_status";

-- Meetings already on self check-in count from when they were created.
UPDATE "ScheduledMeeting" SET "selfCheckInSince" = "createdAt" WHERE "attendanceMode" = 'SelfCheckIn' AND "selfCheckInSince" IS NULL;
