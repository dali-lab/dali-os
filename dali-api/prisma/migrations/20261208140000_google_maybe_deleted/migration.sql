ALTER TABLE "ScheduledMeeting"
  ADD COLUMN "googleMaybeDeletedAt" TIMESTAMP(3),
  ADD COLUMN "googleMaybeDeletedDismissedAt" TIMESTAMP(3);
