import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  isCore: vi.fn(),
  partnerContact: vi.fn(),
  partnerMeeting: vi.fn(),
  partnerMeetingRequest: vi.fn(),
  partnerReferral: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    partnerContact: { findUnique: h.partnerContact },
    partnerMeeting: { findFirst: h.partnerMeeting },
    partnerMeetingRequest: { findUnique: h.partnerMeetingRequest },
    partnerReferral: { findUnique: h.partnerReferral },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: h.isCore }));

import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const row = (): EventRow => ({
  id: "e1", type: "x", entityType: "PartnerMeeting", entityId: "m1", actorId: "core", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n,
});
const request = new Request("http://x");

beforeEach(() => {
  vi.resetAllMocks();
  h.isCore.mockResolvedValue(false);
  h.partnerContact.mockResolvedValue({ id: "c1", memberships: [{ orgId: "o1" }] });
});

describe("partner-meeting", () => {
  const rule = VISIBILITY["partner-meeting"]!;

  it("shows Core every meeting without looking anything up", async () => {
    h.isCore.mockResolvedValue(true);
    expect(await rule(row(), { userId: "core" }, request)).toBe(true);
    expect(h.partnerMeeting).not.toHaveBeenCalled();
  });

  it("shows a partner a meeting on an application they can see, and hides others", async () => {
    h.partnerMeeting.mockResolvedValue({ id: "m1" });
    expect(await rule(row(), { userId: "p" }, request)).toBe(true);
    expect(h.partnerMeeting.mock.calls[0]![0].where.id).toBe("m1");
    h.partnerMeeting.mockResolvedValue(null);
    expect(await rule(row(), { userId: "p" }, request)).toBe(false);
  });

  it("hides it from someone with no partner account", async () => {
    h.partnerContact.mockResolvedValue(null);
    expect(await rule(row(), { userId: "x" }, request)).toBe(false);
  });
});

describe("partner-meeting-request", () => {
  const rule = VISIBILITY["partner-meeting-request"]!;

  it("shows Core and the requesting contact only", async () => {
    h.partnerMeetingRequest.mockResolvedValue({ contact: { userId: "p" } });
    expect(await rule(row(), { userId: "p" }, request)).toBe(true);
    expect(await rule(row(), { userId: "other" }, request)).toBe(false);
    h.isCore.mockResolvedValue(true);
    expect(await rule(row(), { userId: "core" }, request)).toBe(true);
  });

  it("hides a missing request", async () => {
    h.partnerMeetingRequest.mockResolvedValue(null);
    expect(await rule(row(), { userId: "p" }, request)).toBe(false);
  });
});

describe("partner-referral", () => {
  const rule = VISIBILITY["partner-referral"]!;

  it("shows Core and the referring member only", async () => {
    h.partnerReferral.mockResolvedValue({ referredByUserId: "m" });
    expect(await rule(row(), { userId: "m" }, request)).toBe(true);
    expect(await rule(row(), { userId: "other" }, request)).toBe(false);
    h.isCore.mockResolvedValue(true);
    expect(await rule(row(), { userId: "core" }, request)).toBe(true);
  });

  it("hides a missing referral", async () => {
    h.partnerReferral.mockResolvedValue(null);
    expect(await rule(row(), { userId: "m" }, request)).toBe(false);
  });
});

describe("partner-contact", () => {
  const rule = VISIBILITY["partner-contact"]!;

  it("shows Core and the contact's own account only", async () => {
    h.partnerContact.mockResolvedValue({ userId: "p" });
    expect(await rule(row(), { userId: "p" }, request)).toBe(true);
    expect(await rule(row(), { userId: "other" }, request)).toBe(false);
    h.isCore.mockResolvedValue(true);
    expect(await rule(row(), { userId: "core" }, request)).toBe(true);
  });

  it("hides a contact with no account from other viewers", async () => {
    h.partnerContact.mockResolvedValue({ userId: null });
    expect(await rule(row(), { userId: "p" }, request)).toBe(false);
  });
});
