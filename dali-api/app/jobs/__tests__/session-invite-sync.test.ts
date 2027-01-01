import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  educationSession: { findMany: vi.fn(), update: vi.fn() },
  educationInviteCancellation: { findMany: vi.fn(), delete: vi.fn() },
  educationOffering: { findUnique: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));

const env = vi.hoisted(() => ({ appEnv: "prod" }));
vi.mock("~/lib/app-env", () => ({
  getAppEnv: () => env.appEnv,
  getFrontendUrl: () => "https://os.example",
}));
vi.mock("~/lib/gmail", () => ({ getGmailAccessToken: vi.fn() }));
vi.mock("~/lib/gmail-integration.server", () => ({ getCalendarSender: vi.fn(), noteSenderHealth: vi.fn() }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  createGoogleCalendarEvent: vi.fn(),
  patchGoogleCalendarEvent: vi.fn(),
  deleteGoogleCalendarEvent: vi.fn(),
}));
vi.mock("~/education/lib/notifications.server", () => ({
  recipientEmail: (u: { daliEmail: string | null; dartmouthEmail: string | null }) => u.daliEmail ?? u.dartmouthEmail,
}));

import { getGmailAccessToken } from "~/lib/gmail";
import { getCalendarSender, noteSenderHealth } from "~/lib/gmail-integration.server";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  patchGoogleCalendarEvent,
} from "~/calendar/lib/google-calendar.server";
import { inviteEvent, inviteSignature } from "~/education/lib/session-invites";
import { runSessionInviteSync } from "../session-invite-sync.server";
import { offeringInviteStatus, syncSessionInvites } from "~/education/lib/session-invite-sync.server";

const NOW = new Date("2027-01-10T12:00:00Z");
const ctx = { now: NOW, lastSuccessAt: null, settings: {} };

const student = (email: string) => ({
  applicant: { id: email, firstName: "S", daliEmail: null, dartmouthEmail: email, personalEmail: null, netId: null },
});

const instructor = (email: string) => ({
  user: { id: email, firstName: "I", daliEmail: email, dartmouthEmail: null, personalEmail: null, netId: null },
});

const row = (over: Record<string, unknown> = {}, offering: Record<string, unknown> = {}) => ({
  id: "s1",
  sequence: 1,
  title: "Kickoff",
  datetime: new Date("2027-01-13T23:30:00Z"),
  endsAt: new Date("2027-01-14T01:00:00Z"),
  location: "Sudikoff 007",
  notes: null,
  inviteEventId: null,
  inviteSignature: null,
  offering: {
    id: "o1",
    title: "UI/UX",
    status: "Published",
    closedOutAt: null,
    applications: [student("a@dartmouth.edu")],
    instructors: [],
    ...offering,
  },
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  env.appEnv = "prod";
  vi.mocked(getCalendarSender).mockResolvedValue({ id: "g1", refreshToken: "rt", sendAsEmail: "edu@example.org" });
  vi.mocked(getGmailAccessToken).mockResolvedValue("tok");
  db.educationInviteCancellation.findMany.mockResolvedValue([]);
  db.educationSession.findMany.mockResolvedValue([]);
  vi.mocked(createGoogleCalendarEvent).mockResolvedValue({ eventId: "ev1", iCalUID: null, htmlLink: null, meetUrl: null });
});

describe("session-invite-sync", () => {
  it("never runs outside prod", async () => {
    env.appEnv = "staging";
    expect(await runSessionInviteSync(ctx)).toEqual({ note: "Session invites only go out from prod" });
    expect(getCalendarSender).not.toHaveBeenCalled();
    expect(db.educationSession.findMany).not.toHaveBeenCalled();
  });

  it("fails in prod when the Education sender has no calendar access", async () => {
    vi.mocked(getCalendarSender).mockResolvedValue(null);
    await expect(runSessionInviteSync(ctx)).rejects.toThrow(/Education sender/);
    expect(getCalendarSender).toHaveBeenCalledWith("Education");
    expect(db.educationSession.findMany).not.toHaveBeenCalled();
  });

  it("invites the instructors along with the approved students", async () => {
    db.educationSession.findMany.mockResolvedValue([row({}, { instructors: [instructor("i@dali.dartmouth.edu")] })]);
    await runSessionInviteSync(ctx);
    expect(vi.mocked(createGoogleCalendarEvent).mock.calls[0][0].attendees).toEqual([
      { email: "a@dartmouth.edu" },
      { email: "i@dali.dartmouth.edu" },
    ]);
  });

  it("sends no invite to instructors alone when no student is approved", async () => {
    db.educationSession.findMany.mockResolvedValue([row({}, { applications: [], instructors: [instructor("i@dali.dartmouth.edu")] })]);
    await runSessionInviteSync(ctx);
    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("creates an invite as the Education sender, with guests hidden from each other, and stores it", async () => {
    db.educationSession.findMany.mockResolvedValue([row()]);
    expect(await runSessionInviteSync(ctx)).toEqual({ items: 1, failed: 0, errors: [] });
    expect(createGoogleCalendarEvent).toHaveBeenCalledWith({
      accessToken: "tok",
      summary: "UI/UX: 1. Kickoff",
      description: "Course page: https://os.example/education/o1",
      location: "Sudikoff 007",
      startIso: "2027-01-13T23:30:00.000Z",
      endIso: "2027-01-14T01:00:00.000Z",
      attendees: [{ email: "a@dartmouth.edu" }],
      guestsCanSeeOtherGuests: false,
      privateProperties: { daliEducationSessionId: "s1" },
      sendUpdates: "all",
    });
    const expected = inviteEvent(
      { title: "UI/UX", url: "https://os.example/education/o1" },
      row() as never,
      ["a@dartmouth.edu"],
    );
    expect(db.educationSession.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { inviteEventId: "ev1", inviteSignature: inviteSignature(expected) },
    });
    expect(noteSenderHealth).toHaveBeenCalledWith("g1", null);
  });

  it("adds a newly approved student to an existing invite", async () => {
    db.educationSession.findMany.mockResolvedValue([
      row({ inviteEventId: "ev1", inviteSignature: "old" }, { applications: [student("a@dartmouth.edu"), student("b@dartmouth.edu")] }),
    ]);
    await runSessionInviteSync(ctx);
    expect(patchGoogleCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "ev1",
        attendees: [{ email: "a@dartmouth.edu" }, { email: "b@dartmouth.edu" }],
        sendUpdates: "all",
      }),
    );
    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("recreates an invite whose event was removed on Google", async () => {
    db.educationSession.findMany.mockResolvedValue([row({ inviteEventId: "gone", inviteSignature: "old" })]);
    vi.mocked(patchGoogleCalendarEvent).mockRejectedValue(new Error("Google events.patch failed (404): Not Found"));
    await runSessionInviteSync(ctx);
    expect(createGoogleCalendarEvent).toHaveBeenCalledOnce();
    expect(db.educationSession.update.mock.calls[0][0].data.inviteEventId).toBe("ev1");
  });

  it("cancels the invite when the course is no longer published", async () => {
    db.educationSession.findMany.mockResolvedValue([row({ inviteEventId: "ev1", inviteSignature: "x" }, { status: "Draft" })]);
    await runSessionInviteSync(ctx);
    expect(deleteGoogleCalendarEvent).toHaveBeenCalledWith({ accessToken: "tok", eventId: "ev1", sendUpdates: "all" });
    expect(db.educationSession.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { inviteEventId: null, inviteSignature: null },
    });
  });

  it("cancels invites for deleted sessions and clears them once Google confirms", async () => {
    db.educationInviteCancellation.findMany.mockResolvedValue([{ eventId: "ev9" }, { eventId: "ev10" }]);
    vi.mocked(deleteGoogleCalendarEvent).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Google events.delete failed (500)"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runSessionInviteSync(ctx);
    expect(db.educationInviteCancellation.delete).toHaveBeenCalledExactlyOnceWith({ where: { eventId: "ev9" } });
    expect(result).toEqual({ items: 1, failed: 1, errors: ["cancel ev10: Google events.delete failed (500)"] });
    expect(noteSenderHealth).toHaveBeenCalledWith("g1", "1 session invite updates failed");
  });

  it("keeps going after one session fails and leaves it to retry", async () => {
    db.educationSession.findMany.mockResolvedValue([row(), row({ id: "s2", sequence: 2 })]);
    vi.mocked(createGoogleCalendarEvent)
      .mockRejectedValueOnce(new Error("Google events.insert failed (500)"))
      .mockResolvedValueOnce({ eventId: "ev2", iCalUID: null, htmlLink: null, meetUrl: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runSessionInviteSync(ctx)).toEqual({
      items: 1,
      failed: 1,
      errors: ["session s1: Google events.insert failed (500)"],
    });
    expect(db.educationSession.update).toHaveBeenCalledOnce();
    expect(db.educationSession.update.mock.calls[0][0].where).toEqual({ id: "s2" });
  });

  it("skips sessions that already ended", async () => {
    db.educationSession.findMany.mockResolvedValue([
      row({ datetime: new Date("2027-01-10T10:00:00Z"), endsAt: new Date("2027-01-10T11:00:00Z") }),
    ]);
    expect(await runSessionInviteSync(ctx)).toEqual({ items: 0, failed: 0, errors: [] });
    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("reports zero items when every update fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.educationSession.findMany.mockResolvedValue([row()]);
    vi.mocked(createGoogleCalendarEvent).mockRejectedValue(new Error("Google events.insert failed (403)"));
    expect(await runSessionInviteSync(ctx)).toMatchObject({ items: 0, failed: 1 });
  });

  it("notes when the per-run Google call cap left sessions for next run", async () => {
    db.educationInviteCancellation.findMany.mockResolvedValue(Array.from({ length: 60 }, (_, i) => ({ eventId: `c${i}` })));
    db.educationSession.findMany.mockResolvedValue([row()]);
    const result = await runSessionInviteSync(ctx);
    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(result).toMatchObject({ items: 60, note: "stopped at 60 calendar calls, the rest go next run" });
  });
});

describe("syncSessionInvites for one course", () => {
  it("only looks at that course's sessions and leaves the cancellation queue to the job", async () => {
    db.educationSession.findMany.mockResolvedValue([row()]);
    expect(await syncSessionInvites({ now: NOW, offeringId: "o1" })).toEqual({ items: 1, failed: 0, errors: [] });
    expect(db.educationSession.findMany.mock.calls[0][0].where).toMatchObject({ offeringId: "o1" });
    expect(db.educationInviteCancellation.findMany).not.toHaveBeenCalled();
    expect(createGoogleCalendarEvent).toHaveBeenCalledOnce();
  });

  it("the job still covers every course", async () => {
    await runSessionInviteSync(ctx);
    expect(db.educationSession.findMany.mock.calls[0][0].where).not.toHaveProperty("offeringId");
    expect(db.educationInviteCancellation.findMany).toHaveBeenCalled();
  });
});

describe("offeringInviteStatus", () => {
  const offering = (over: Record<string, unknown> = {}) => ({
    status: "Published",
    closedOutAt: null,
    sessions: [{ datetime: new Date("2027-01-13T23:30:00Z"), endsAt: new Date("2027-01-14T01:00:00Z"), inviteSignature: null }],
    applications: [student("a@dartmouth.edu"), student("b@dartmouth.edu")],
    instructors: [],
    ...over,
  });

  it("counts approved students who aren't on the invites yet", async () => {
    db.educationOffering.findUnique.mockResolvedValue(offering());
    expect(await offeringInviteStatus("o1", NOW)).toEqual({ upcoming: 1, people: 2, notInvited: 2, sendsFromHere: true });
    expect(db.educationOffering.findUnique.mock.calls[0][0].select.applications.where).toEqual({ status: "Approved" });
  });

  it("counts the instructors with the students", async () => {
    db.educationOffering.findUnique.mockResolvedValue(offering({ instructors: [instructor("i@dali.dartmouth.edu")] }));
    expect(await offeringInviteStatus("o1", NOW)).toMatchObject({ people: 3, notInvited: 3 });
  });

  it("leaves the instructors out until a student is approved", async () => {
    db.educationOffering.findUnique.mockResolvedValue(offering({ applications: [], instructors: [instructor("i@dali.dartmouth.edu")] }));
    expect(await offeringInviteStatus("o1", NOW)).toMatchObject({ people: 0, notInvited: 0 });
  });

  it("says when invites can't go out from this copy of DALI OS", async () => {
    env.appEnv = "staging";
    db.educationOffering.findUnique.mockResolvedValue(offering());
    expect(await offeringInviteStatus("o1", NOW)).toMatchObject({ sendsFromHere: false });
  });

  it("is empty for a course that isn't live", async () => {
    db.educationOffering.findUnique.mockResolvedValue(offering({ status: "Draft" }));
    expect(await offeringInviteStatus("o1", NOW)).toBeNull();
    db.educationOffering.findUnique.mockResolvedValue(offering({ closedOutAt: NOW }));
    expect(await offeringInviteStatus("o1", NOW)).toBeNull();
    db.educationOffering.findUnique.mockResolvedValue(null);
    expect(await offeringInviteStatus("o1", NOW)).toBeNull();
  });
});
