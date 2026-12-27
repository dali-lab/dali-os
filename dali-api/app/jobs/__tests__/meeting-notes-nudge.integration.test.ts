import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/notify.server", () => ({ notify: vi.fn(async () => ({ inApp: 1, emailed: 0, slackDmed: 0 })) }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { runMeetingNotesNudge } from "~/jobs/meeting-notes-nudge.server";

const NOW = new Date();
const START = new Date(NOW.getTime() - 2 * 60 * 60 * 1000);
const run = () => runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });

let userId: string;
let meetingId: string;

async function seedRecording(opts: { userId?: string; insertedAt?: Date; updatedAt?: Date; meeting?: boolean } = {}) {
  const rec = await prisma.meetingRecording.create({
    data: {
      documentName: "doc:page1:body",
      userId: opts.userId ?? userId,
      status: "Done",
      scheduledMeetingId: opts.meeting === false ? null : meetingId,
      occurrenceStart: START,
      insertedAt: opts.insertedAt ?? null,
    },
  });
  if (opts.updatedAt) {
    await prisma.$executeRaw`UPDATE "MeetingRecording" SET "updatedAt" = ${opts.updatedAt}::timestamp WHERE "id" = ${rec.id}`;
  }
  return rec;
}

beforeEach(async () => {
  vi.mocked(notify).mockClear();
  const user = await prisma.user.create({
    data: { firstName: "Ada", lastName: "Tester", daliEmail: "ada@example.edu" },
  });
  userId = user.id;
  const meeting = await prisma.scheduledMeeting.create({
    data: {
      organizerId: userId,
      title: "Standup",
      durationMinutes: 30,
      scopeType: "None",
      ownerCalendarEmail: "ada@example.edu",
    },
  });
  meetingId = meeting.id;
});

describe("runMeetingNotesNudge (database)", () => {
  it("nudges a waiting recording once, then skips it on the next run", async () => {
    const rec = await seedRecording();
    expect(await run()).toMatchObject({ items: 1, failed: 0 });
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: expect.objectContaining({ link: `/documents/page1?transcript=${rec.id}` }) }),
    );
    vi.mocked(notify).mockClear();
    expect(await run()).toMatchObject({ items: 0, failed: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("leaves out inserted, unlinked and week-old recordings", async () => {
    await seedRecording({ insertedAt: NOW });
    await seedRecording({ meeting: false });
    await seedRecording({ updatedAt: new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000) });
    expect(await run()).toMatchObject({ items: 0, failed: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("skips a recording whose occurrence was already nudged for that user", async () => {
    await seedRecording();
    await prisma.meetingReminderLog.create({
      data: { scheduledMeetingId: meetingId, occurrenceStart: START, userId, kind: "TranscriptReady" },
    });
    const other = await prisma.user.create({
      data: { firstName: "Grace", lastName: "Tester", daliEmail: "grace@example.edu" },
    });
    await seedRecording({ userId: other.id });
    expect(await run()).toMatchObject({ items: 1, failed: 0 });
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ recipients: [{ userId: other.id }] }));
  });
});
