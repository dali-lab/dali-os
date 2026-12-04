import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getUserRoles: vi.fn(),
  canViewMeeting: vi.fn(),
  canManageMeeting: vi.fn(),
  findReadableAccount: vi.fn(),
  canReadRecording: vi.fn(),
  listGroups: vi.fn(),
}));
vi.mock("~/lib/db.server", () => {
  const model = () => ({ findUnique: vi.fn() });
  return {
    prisma: {
      galleryPost: model(),
      releaseNote: model(),
      roomBooking: model(),
      bookingLink: model(),
      booking: model(),
      scheduledMeeting: model(),
      meetingRecording: model(),
      meetingTimeProposal: model(),
    },
  };
});
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles, isCore: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ listVisibleGroupIdsForUser: h.listGroups }));
vi.mock("~/calendar/lib/meeting-access.server", () => ({
  canViewMeeting: h.canViewMeeting,
  canManageMeeting: h.canManageMeeting,
}));
vi.mock("~/email/lib/access.server", () => ({ findReadableAccount: h.findReadableAccount }));
vi.mock("~/calendar/lib/meeting-recording.server", () => ({ canReadRecording: h.canReadRecording }));

import { prisma } from "~/lib/db.server";
import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const row = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1", type: "x", entityType: "X", entityId: "x1", actorId: "a1", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n, ...over,
});
const request = new Request("http://x");
const rule = (key: string, event: EventRow, userId = "u1") => VISIBILITY[key]!(event, { userId }, request);
const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.clearAllMocks();
  h.getUserRoles.mockResolvedValue({ isCore: false, isLabMemberOrAlum: true });
});

describe("gallery rules", () => {
  it("shows lab events to members and alumni and nobody else", async () => {
    expect(await rule("gallery-lab", row())).toBe(true);
    h.getUserRoles.mockResolvedValue({ isCore: false, isLabMemberOrAlum: false });
    expect(await rule("gallery-lab", row())).toBe(false);
  });

  it("hides a hidden post from members who aren't its author, but not from Core or the author", async () => {
    db.galleryPost.findUnique.mockResolvedValue({ hiddenAt: new Date(), authorId: "author" });
    expect(await rule("gallery-post", row())).toBe(false);
    expect(await rule("gallery-post", row(), "author")).toBe(true);
    h.getUserRoles.mockResolvedValue({ isCore: true, isLabMemberOrAlum: false });
    expect(await rule("gallery-post", row())).toBe(true);
    db.galleryPost.findUnique.mockResolvedValue({ hiddenAt: null, authorId: "author" });
    h.getUserRoles.mockResolvedValue({ isCore: false, isLabMemberOrAlum: true });
    expect(await rule("gallery-post", row())).toBe(true);
  });

  it("shows moderation events to Core and the post's author only", async () => {
    db.galleryPost.findUnique.mockResolvedValue({ authorId: "author" });
    expect(await rule("gallery-moderation", row())).toBe(false);
    expect(await rule("gallery-moderation", row(), "author")).toBe(true);
    h.getUserRoles.mockResolvedValue({ isCore: true, isLabMemberOrAlum: false });
    expect(await rule("gallery-moderation", row())).toBe(true);
  });
});

describe("misc rules", () => {
  it("shows an unpublished release note to Core only, and a published one by audience", async () => {
    db.releaseNote.findUnique.mockResolvedValue({ status: "Draft", allMembers: true, groupIds: [] });
    expect(await rule("misc-release-note", row())).toBe(false);
    h.getUserRoles.mockResolvedValue({ isCore: true, isLabMemberOrAlum: true });
    expect(await rule("misc-release-note", row())).toBe(true);
    h.getUserRoles.mockResolvedValue({ isCore: false, isLabMemberOrAlum: true });
    h.listGroups.mockResolvedValue([{ id: "g1" }]);
    db.releaseNote.findUnique.mockResolvedValue({ status: "Published", allMembers: false, groupIds: ["g1"] });
    expect(await rule("misc-release-note", row())).toBe(true);
    db.releaseNote.findUnique.mockResolvedValue({ status: "Published", allMembers: false, groupIds: ["g2"] });
    expect(await rule("misc-release-note", row())).toBe(false);
  });
});

describe("email rules", () => {
  it("shows mail comments only to readers of the inbox, and never for a personal inbox", async () => {
    const event = row({ data: { accountId: "a1", threadId: "t1" } });
    h.findReadableAccount.mockResolvedValue({ id: "a1", kind: "Shared" });
    expect(await rule("email-inbox-readers", event)).toBe(true);
    expect(h.findReadableAccount).toHaveBeenCalledWith("u1", "a1", request);
    h.findReadableAccount.mockResolvedValue({ id: "a1", kind: "Personal" });
    expect(await rule("email-inbox-readers", event)).toBe(false);
    h.findReadableAccount.mockResolvedValue(null);
    expect(await rule("email-inbox-readers", event)).toBe(false);
    expect(await rule("email-inbox-readers", row({ data: {} }))).toBe(false);
  });

  it("shows email template events to Core", async () => {
    expect(await rule("email-core", row())).toBe(false);
    h.getUserRoles.mockResolvedValue({ isCore: true });
    expect(await rule("email-core", row())).toBe(true);
  });
});

describe("rooms rules", () => {
  it("hides hiring-sourced bookings from lab members who didn't make them", async () => {
    db.roomBooking.findUnique.mockResolvedValue({ source: "Interview", userId: "lead" });
    expect(await rule("rooms-booking", row())).toBe(false);
    expect(await rule("rooms-booking", row(), "lead")).toBe(true);
    db.roomBooking.findUnique.mockResolvedValue({ source: "Web", userId: "lead" });
    expect(await rule("rooms-booking", row())).toBe(true);
    db.roomBooking.findUnique.mockResolvedValue(null);
    expect(await rule("rooms-booking", row())).toBe(false);
  });
});

describe("booking rules", () => {
  it("shows link and booking events to the host only", async () => {
    db.bookingLink.findUnique.mockResolvedValue({ ownerId: "host" });
    expect(await rule("booking-link-owner", row(), "host")).toBe(true);
    expect(await rule("booking-link-owner", row(), "guest")).toBe(false);
    db.booking.findUnique.mockResolvedValue({ link: { ownerId: "host" } });
    expect(await rule("booking-owner", row(), "host")).toBe(true);
    expect(await rule("booking-owner", row(), "other")).toBe(false);
    db.booking.findUnique.mockResolvedValue(null);
    expect(await rule("booking-owner", row(), "host")).toBe(false);
  });
});

describe("calendar rules", () => {
  const meeting = { id: "m1", organizerId: "org", projectId: null, participantUserIds: [] };

  it("defers to canViewMeeting, and refuses a missing meeting", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting);
    h.canViewMeeting.mockResolvedValue(true);
    expect(await rule("calendar-meeting", row({ entityId: "m1" }))).toBe(true);
    expect(h.canViewMeeting).toHaveBeenCalledWith("u1", meeting, request);
    h.canViewMeeting.mockResolvedValue(false);
    expect(await rule("calendar-meeting", row())).toBe(false);
    db.scheduledMeeting.findUnique.mockResolvedValue(null);
    expect(await rule("calendar-meeting", row())).toBe(false);
  });

  it("shows attendance to the person marked and to people who can manage the meeting", async () => {
    const event = row({ data: { meetingId: "m1", userId: "marked" } });
    expect(await rule("calendar-attendance", event, "marked")).toBe(true);
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting);
    h.canManageMeeting.mockResolvedValue(false);
    expect(await rule("calendar-attendance", event, "peer")).toBe(false);
    h.canManageMeeting.mockResolvedValue(true);
    expect(await rule("calendar-attendance", event, "lead")).toBe(true);
    expect(await rule("calendar-attendance", row({ data: {} }), "lead")).toBe(false);
  });

  it("shows recordings to whoever can read the note, and a deleted one to its owner only", async () => {
    db.meetingRecording.findUnique.mockResolvedValue({ userId: "o", documentName: "doc:p1:body" });
    h.canReadRecording.mockResolvedValue("viewer");
    expect(await rule("calendar-recording", row())).toBe(true);
    h.canReadRecording.mockResolvedValue(null);
    expect(await rule("calendar-recording", row())).toBe(false);
    db.meetingRecording.findUnique.mockResolvedValue(null);
    expect(await rule("calendar-recording", row({ data: { ownerId: "o" } }), "o")).toBe(true);
    expect(await rule("calendar-recording", row({ data: { ownerId: "o" } }), "u1")).toBe(false);
  });

  it("shows time proposals to the organizer and the proposer", async () => {
    db.meetingTimeProposal.findUnique.mockResolvedValue({ proposedByUserId: "p", meeting: { organizerId: "org" } });
    expect(await rule("calendar-proposal", row(), "p")).toBe(true);
    expect(db.meetingTimeProposal.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ select: { proposedByUserId: true, meeting: { select: { organizerId: true } } } }),
    );
    expect(await rule("calendar-proposal", row(), "org")).toBe(true);
    expect(await rule("calendar-proposal", row(), "other")).toBe(false);
    db.meetingTimeProposal.findUnique.mockResolvedValue(null);
    expect(await rule("calendar-proposal", row(), "org")).toBe(false);
  });
});
