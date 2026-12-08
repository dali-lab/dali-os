CREATE TYPE "MeetingCancelReason" AS ENUM ('Stopped', 'Folded', 'DeletedInGoogle', 'CancelledInDali');

ALTER TABLE "ScheduledMeeting"
  ADD COLUMN "googleOrganizerEmail" TEXT,
  ADD COLUMN "continuesFromId" TEXT,
  ADD COLUMN "cancelReason" "MeetingCancelReason",
  ADD COLUMN "googleReadAt" TIMESTAMP(3),
  ADD COLUMN "googleReadError" TEXT,
  ADD COLUMN "googleReadFailures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "googleUpdated" TEXT,
  ADD COLUMN "googleEtag" TEXT,
  ADD COLUMN "googleSnapshot" JSONB,
  ADD COLUMN "googlePushPending" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "googleAddedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "GoogleReconcileLog" (
  "id" TEXT NOT NULL,
  "scheduledMeetingId" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoogleReconcileLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GoogleSyncCursor" (
  "linkId" TEXT NOT NULL,
  "calendarId" TEXT NOT NULL,
  "discoveredAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GoogleSyncCursor_pkey" PRIMARY KEY ("linkId", "calendarId")
);

CREATE INDEX "ScheduledMeeting_googleReadAt_idx" ON "ScheduledMeeting"("googleReadAt");
CREATE INDEX "ScheduledMeeting_continuesFromId_idx" ON "ScheduledMeeting"("continuesFromId");
CREATE INDEX "GoogleReconcileLog_scheduledMeetingId_createdAt_idx" ON "GoogleReconcileLog"("scheduledMeetingId", "createdAt");
CREATE INDEX "GoogleReconcileLog_createdAt_idx" ON "GoogleReconcileLog"("createdAt");

ALTER TABLE "ScheduledMeeting" ADD CONSTRAINT "ScheduledMeeting_continuesFromId_fkey"
  FOREIGN KEY ("continuesFromId") REFERENCES "ScheduledMeeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "GoogleReconcileLog" ADD CONSTRAINT "GoogleReconcileLog_scheduledMeetingId_fkey"
  FOREIGN KEY ("scheduledMeetingId") REFERENCES "ScheduledMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Built only when no two live rows share an externalEventId, so the deploy can't fail on existing data.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ScheduledMeeting"
    WHERE "externalEventId" IS NOT NULL AND "status" <> 'Cancelled'
    GROUP BY "externalEventId" HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'ScheduledMeeting_externalEventId_live: live duplicates exist, index not created';
  ELSE
    CREATE UNIQUE INDEX "ScheduledMeeting_externalEventId_live" ON "ScheduledMeeting"("externalEventId")
      WHERE "externalEventId" IS NOT NULL AND "status" <> 'Cancelled';
  END IF;
END $$;
