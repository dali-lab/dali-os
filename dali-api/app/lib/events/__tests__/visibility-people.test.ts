import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  isCore: vi.fn(),
  isAdmin: vi.fn(),
  findGroup: vi.fn(),
  findBinding: vi.fn(),
  inAudience: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: { groupDefinition: { findUnique: h.findGroup }, signingBinding: { findUnique: h.findBinding } },
}));
vi.mock("~/signing/lib/state.server", () => ({ isInMemberAudience: h.inAudience }));
vi.mock("~/lib/roles", () => ({
  isCore: h.isCore,
  isAdmin: h.isAdmin,
  isLabMemberOrAlum: vi.fn(),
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
