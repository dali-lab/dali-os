import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { mockedPrisma } from "~/test-utils/prisma";
import { sendClaimed, type MeetingReminderClaim } from "../meeting-reminder-log.server";

const db = mockedPrisma();
const claim: MeetingReminderClaim = {
  scheduledMeetingId: "m1",
  occurrenceStart: new Date("2026-07-15T15:00:00Z"),
  userId: "u1",
  kind: "Reminder",
};
const reached = { inApp: 1, emailed: 0, slackDmed: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.meetingReminderLog.create.mockResolvedValue({} as never);
  db.meetingReminderLog.deleteMany.mockResolvedValue({ count: 1 } as never);
});

describe("sendClaimed", () => {
  it("claims, then sends with a key per meeting, occurrence and kind", async () => {
    const send = vi.fn().mockResolvedValue(reached);
    expect(await sendClaimed(claim, send)).toBe("sent");
    expect(db.meetingReminderLog.create).toHaveBeenCalledWith({ data: claim });
    expect(send).toHaveBeenCalledWith("meeting.Reminder:m1:2026-07-15T15:00:00.000Z");
  });

  it("skips the send when another run holds the claim", async () => {
    db.meetingReminderLog.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }) as never);
    const send = vi.fn();
    expect(await sendClaimed(claim, send)).toBe("taken");
    expect(send).not.toHaveBeenCalled();
  });

  it("rethrows other claim errors", async () => {
    db.meetingReminderLog.create.mockRejectedValue(new Error("db down") as never);
    await expect(sendClaimed(claim, vi.fn())).rejects.toThrow("db down");
  });

  it("reports muted when no channel was reached and keeps the claim", async () => {
    expect(await sendClaimed(claim, vi.fn().mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 }))).toBe("muted");
    expect(db.meetingReminderLog.deleteMany).not.toHaveBeenCalled();
  });

  it("releases the claim and rethrows the send error", async () => {
    await expect(sendClaimed(claim, vi.fn().mockRejectedValue(new Error("smtp")))).rejects.toThrow("smtp");
    expect(db.meetingReminderLog.deleteMany).toHaveBeenCalledWith({ where: claim });
  });

  it("still rethrows the send error when the release fails", async () => {
    db.meetingReminderLog.deleteMany.mockRejectedValue(new Error("db down") as never);
    await expect(sendClaimed(claim, vi.fn().mockRejectedValue(new Error("smtp")))).rejects.toThrow("smtp");
  });
});
