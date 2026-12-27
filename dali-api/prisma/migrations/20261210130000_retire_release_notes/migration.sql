-- Retires release notes: drops the table, enum and per-user seen stamp, and
-- the notifications and preferences for the release.published event.
DELETE FROM "Notification" WHERE "eventType" = 'release.published';
DELETE FROM "NotificationPreference" WHERE "eventType" = 'release.published';

-- AlterTable
ALTER TABLE "User" DROP COLUMN "releaseNotesSeenAt";

-- DropTable
DROP TABLE "ReleaseNote";

-- DropEnum
DROP TYPE "ReleaseNoteStatus";
