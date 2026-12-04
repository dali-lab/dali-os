import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  isCore: vi.fn(),
  isAdmin: vi.fn(),
  findGroup: vi.fn(),
  findBinding: vi.fn(),
  findResponse: vi.fn(),
  findEvent: vi.fn(),
  findInvite: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  getUserRoles: vi.fn(),
  inAudience: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    groupDefinition: { findUnique: h.findGroup },
    signingBinding: { findUnique: h.findBinding },
    opportunityResponse: { findUnique: h.findResponse },
    communityEvent: { findUnique: h.findEvent },
    coffeeChatInvite: { findUnique: h.findInvite },
  },
}));
vi.mock("~/signing/lib/state.server", () => ({ isInMemberAudience: h.inAudience }));
vi.mock("~/lib/roles", () => ({
  isCore: h.isCore,
  isAdmin: h.isAdmin,
  isLabMemberOrAlum: h.isLabMemberOrAlum,
  getUserRoles: h.getUserRoles,
}));

import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const row = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1", type: "x", entityType: "User", entityId: "u1", actorId: "a1", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n, ...over,
});
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  h.isCore.mockResolvedValue(false);
  h.isAdmin.mockResolvedValue(false);
  h.isLabMemberOrAlum.mockResolvedValue(true);
  h.getUserRoles.mockResolvedValue({ isAlumni: false });
});

describe("members-core", () => {
  it("defers to isCore for the viewer and request", async () => {
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["members-core"]!(row(), { userId: "v" }, request)).toBe(true);
    expect(h.isCore).toHaveBeenCalledWith("v", request);
    h.isCore.mockResolvedValue(false);
    expect(await VISIBILITY["members-core"]!(row(), { userId: "v" }, request)).toBe(false);
  });
});

describe("members-core-or-subject", () => {
  it("shows the event to the member it is about without a Core check", async () => {
    expect(await VISIBILITY["members-core-or-subject"]!(row({ entityId: "v" }), { userId: "v" }, request)).toBe(true);
    expect(h.isCore).not.toHaveBeenCalled();
  });

  it("shows it to Core and hides it from other members", async () => {
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["members-core-or-subject"]!(row(), { userId: "v" }, request)).toBe(true);
    h.isCore.mockResolvedValue(false);
    expect(await VISIBILITY["members-core-or-subject"]!(row(), { userId: "v" }, request)).toBe(false);
  });
});

describe("members-group", () => {
  it("shows a group event to admins without reading the group", async () => {
    h.isAdmin.mockResolvedValue(true);
    expect(await VISIBILITY["members-group"]!(row({ entityId: "g1" }), { userId: "v" }, request)).toBe(true);
    expect(h.findGroup).not.toHaveBeenCalled();
  });

  it("shows it to a member of the group only", async () => {
    h.findGroup.mockResolvedValue({ staticMemberIds: ["v", "w"] });
    expect(await VISIBILITY["members-group"]!(row({ entityId: "g1" }), { userId: "v" }, request)).toBe(true);
    expect(h.findGroup).toHaveBeenCalledWith({ where: { id: "g1" }, select: { staticMemberIds: true } });
    expect(await VISIBILITY["members-group"]!(row({ entityId: "g1" }), { userId: "z" }, request)).toBe(false);
  });

  it("hides it when the group no longer exists", async () => {
    h.findGroup.mockResolvedValue(null);
    expect(await VISIBILITY["members-group"]!(row({ entityId: "g1" }), { userId: "v" }, request)).toBe(false);
  });
});

describe("signing rules", () => {
  it("signing-signer shows a signature to its signer and to Core only", async () => {
    expect(await VISIBILITY["signing-signer"]!(row({ actorId: "v" }), { userId: "v" }, request)).toBe(true);
    expect(h.isCore).not.toHaveBeenCalled();
    expect(await VISIBILITY["signing-signer"]!(row({ actorId: "a" }), { userId: "v" }, request)).toBe(false);
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["signing-signer"]!(row({ actorId: "a" }), { userId: "v" }, request)).toBe(true);
  });

  it("signing-binding shows a binding to Core without reading it", async () => {
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["signing-binding"]!(row({ entityId: "b1" }), { userId: "v" }, request)).toBe(true);
    expect(h.findBinding).not.toHaveBeenCalled();
  });

  it("signing-binding shows it to members of the bound audience only", async () => {
    const binding = { termId: "t1", document: { audience: "Members", audienceGroupId: null } };
    h.findBinding.mockResolvedValue(binding);
    h.inAudience.mockResolvedValue(true);
    expect(await VISIBILITY["signing-binding"]!(row({ entityId: "b1" }), { userId: "v" }, request)).toBe(true);
    expect(h.inAudience).toHaveBeenCalledWith("v", binding);
    h.inAudience.mockResolvedValue(false);
    expect(await VISIBILITY["signing-binding"]!(row({ entityId: "b1" }), { userId: "v" }, request)).toBe(false);
  });

  it("signing-binding hides a binding that no longer exists", async () => {
    h.findBinding.mockResolvedValue(null);
    expect(await VISIBILITY["signing-binding"]!(row({ entityId: "b1" }), { userId: "v" }, request)).toBe(false);
  });
});

describe("alumni-core-or-subject", () => {
  it("shows the event to the alum it is about and to Core only", async () => {
    expect(await VISIBILITY["alumni-core-or-subject"]!(row({ entityId: "v" }), { userId: "v" }, request)).toBe(true);
    expect(await VISIBILITY["alumni-core-or-subject"]!(row(), { userId: "v" }, request)).toBe(false);
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["alumni-core-or-subject"]!(row(), { userId: "v" }, request)).toBe(true);
  });
});

describe("community rules", () => {
  it("community-lab defers to lab membership", async () => {
    expect(await VISIBILITY["community-lab"]!(row(), { userId: "v" }, request)).toBe(true);
    expect(h.isLabMemberOrAlum).toHaveBeenCalledWith("v", request);
    h.isLabMemberOrAlum.mockResolvedValue(false);
    expect(await VISIBILITY["community-lab"]!(row(), { userId: "v" }, request)).toBe(false);
  });

  it("community-opportunity-response shows an interest to its sender, Core and the post author only", async () => {
    h.findResponse.mockResolvedValue({ post: { authorId: "author" } });
    expect(await VISIBILITY["community-opportunity-response"]!(row({ actorId: "v" }), { userId: "v" }, request)).toBe(true);
    expect(await VISIBILITY["community-opportunity-response"]!(row({ actorId: "a" }), { userId: "author" }, request)).toBe(true);
    expect(await VISIBILITY["community-opportunity-response"]!(row({ actorId: "a" }), { userId: "other" }, request)).toBe(false);
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["community-opportunity-response"]!(row({ actorId: "a" }), { userId: "other" }, request)).toBe(true);
  });

  it("community-event hides everything from non-lab viewers", async () => {
    h.isLabMemberOrAlum.mockResolvedValue(false);
    expect(await VISIBILITY["community-event"]!(row(), { userId: "v" }, request)).toBe(false);
    expect(h.findEvent).not.toHaveBeenCalled();
  });

  it("community-event shows an open event to lab members and an alumni-only one to alumni, Core and the host", async () => {
    h.findEvent.mockResolvedValue({ audience: "alumni_and_students", hostId: "host" });
    expect(await VISIBILITY["community-event"]!(row(), { userId: "v" }, request)).toBe(true);
    h.findEvent.mockResolvedValue({ audience: "alumni", hostId: "host" });
    expect(await VISIBILITY["community-event"]!(row(), { userId: "v" }, request)).toBe(false);
    expect(await VISIBILITY["community-event"]!(row(), { userId: "host" }, request)).toBe(true);
    h.getUserRoles.mockResolvedValue({ isAlumni: true });
    expect(await VISIBILITY["community-event"]!(row(), { userId: "v" }, request)).toBe(true);
    h.getUserRoles.mockResolvedValue({ isAlumni: false });
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["community-event"]!(row(), { userId: "v" }, request)).toBe(true);
  });

  it("community-event hides a deleted event", async () => {
    h.findEvent.mockResolvedValue(null);
    expect(await VISIBILITY["community-event"]!(row(), { userId: "v" }, request)).toBe(false);
  });

  it("community-event-organizer shows an RSVP to the member, the host and Core", async () => {
    h.findEvent.mockResolvedValue({ hostId: "host" });
    expect(await VISIBILITY["community-event-organizer"]!(row({ actorId: "v" }), { userId: "v" }, request)).toBe(true);
    expect(await VISIBILITY["community-event-organizer"]!(row({ actorId: "a" }), { userId: "host" }, request)).toBe(true);
    expect(await VISIBILITY["community-event-organizer"]!(row({ actorId: "a" }), { userId: "z" }, request)).toBe(false);
  });

  it("community-coffee-chat-responded never shows a decline to the sender", async () => {
    h.findInvite.mockResolvedValue({ senderId: "sender" });
    const declined = row({ actorId: "recipient", data: { accepted: false } });
    expect(await VISIBILITY["community-coffee-chat-responded"]!(declined, { userId: "recipient" }, request)).toBe(true);
    expect(await VISIBILITY["community-coffee-chat-responded"]!(declined, { userId: "sender" }, request)).toBe(false);
  });

  it("community-coffee-chat-responded shows an accept to the sender and nobody else", async () => {
    h.findInvite.mockResolvedValue({ senderId: "sender" });
    const accepted = row({ actorId: "recipient", data: { accepted: true } });
    expect(await VISIBILITY["community-coffee-chat-responded"]!(accepted, { userId: "sender" }, request)).toBe(true);
    expect(await VISIBILITY["community-coffee-chat-responded"]!(accepted, { userId: "other" }, request)).toBe(false);
  });
});

describe("members-lab-or-subject", () => {
  it("shows a profile change to the member and to lab members only", async () => {
    expect(await VISIBILITY["members-lab-or-subject"]!(row({ entityId: "v" }), { userId: "v" }, request)).toBe(true);
    expect(h.isLabMemberOrAlum).not.toHaveBeenCalled();
    expect(await VISIBILITY["members-lab-or-subject"]!(row(), { userId: "v" }, request)).toBe(true);
    h.isLabMemberOrAlum.mockResolvedValue(false);
    expect(await VISIBILITY["members-lab-or-subject"]!(row(), { userId: "v" }, request)).toBe(false);
  });

  it("shows a non-member subject's profile change only to Core and the subject", async () => {
    h.isLabMemberOrAlum.mockImplementation(async (id: string) => id !== "u1");
    h.isCore.mockResolvedValue(false);
    expect(await VISIBILITY["members-lab-or-subject"]!(row(), { userId: "v" }, request)).toBe(false);
    expect(await VISIBILITY["members-lab-or-subject"]!(row({ entityId: "v" }), { userId: "v" }, request)).toBe(true);
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["members-lab-or-subject"]!(row(), { userId: "v" }, request)).toBe(true);
  });
});
