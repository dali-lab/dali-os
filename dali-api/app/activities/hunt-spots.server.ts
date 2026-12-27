import { prisma } from "~/lib/db.server";
import { questPercent } from "~/alumni/lib/quest";
import { loadQuestProfile } from "~/alumni/lib/alumni-game.server";
import type { HuntSpotKey } from "./hunt-spots";

type TaskCheck = (userId: string, since: Date, targetId?: string) => Promise<boolean>;

const exists = (n: number) => n > 0;

// Each check reads the records the feature already writes. One-time setup
// (classes, inboxes, the JobX extension, a full profile) counts even if done before the hunt; repeatable actions
// must happen during it.
export const TASK_CHECKS: Partial<Record<HuntSpotKey, TaskCheck>> = {
  "gallery-react": (userId, since) =>
    prisma.galleryReaction.count({ where: { userId, createdAt: { gte: since } } }).then(exists),
  "pixel-lorie-note": (userId, since) =>
    prisma.pixelBoardItem
      .count({ where: { authorId: userId, npcId: "lorie", createdAt: { gte: since } } })
      .then(exists),
  "calendar-checkin": (userId, since, targetId) =>
    prisma.meetingAttendance
      .count({
        where: targetId
          ? { userId, scheduledMeetingId: targetId, OR: [{ status: "Here" }, { present: true }] }
          : { userId, checkedInAt: { gte: since } },
      })
      .then(exists),
  "calendar-classes": (userId) => prisma.memberClass.count({ where: { userId } }).then(exists),
  // Attendance adds entries with no role or note, so those alone don't count.
  "timesheet-entry": (userId, since) =>
    prisma.timeEntry
      .count({
        where: { userId, createdAt: { gte: since }, roleRefId: { not: null }, note: { not: null } },
      })
      .then(exists),
  "jobx-extension": (userId) =>
    prisma.event.count({ where: { type: "timesheet.extension.connected", actorId: userId } }).then(exists),
  // Usage is counted per UTC day, so a question from earlier on the first day counts.
  "ask-dali": (userId, since) =>
    prisma.aiUsage
      .count({ where: { userId, day: { gte: since.toISOString().slice(0, 10) }, askCount: { gt: 0 } } })
      .then(exists),
  "profile-complete": async (userId) => questPercent(await loadQuestProfile(userId)) >= 100,
  "drive-star": (userId, since) =>
    prisma.userFavorite.count({ where: { userId, favoritedAt: { gte: since } } }).then(exists),
  "recording-start": (userId, since) =>
    prisma.meetingRecording.count({ where: { userId, createdAt: { gte: since } } }).then(exists),
  "email-inbox": (userId) => prisma.mailSubscription.count({ where: { userId } }).then(exists),
  "journeys-module": (userId, since) =>
    prisma.event
      .count({
        where: {
          type: "journey.progress.step_completed",
          actorId: userId,
          occurredAt: { gte: since },
        },
      })
      .then(exists),
};
