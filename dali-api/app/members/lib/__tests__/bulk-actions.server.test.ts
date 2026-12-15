import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    groupDefinition: { findUnique: vi.fn() },
    domain: { findUnique: vi.fn() },
    outboundMessage: { count: vi.fn() },
  },
}));
vi.mock("~/lib/events/emit.server", () => ({
  withEventsTx: vi.fn(async (_tx: unknown, fn: (db: unknown) => unknown) => fn({ user: { update: vi.fn() } })),
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(async () => ({ id: "t1" })) }));
vi.mock("~/lib/core-cycle.server", () => ({ coreCycleTermIds: vi.fn(async () => ["t1", "t2"]) }));
vi.mock("~/admin/lib/member-roles.server", () => ({ grantCoreTitle: vi.fn() }));
vi.mock("~/admin/lib/domain-leads.server", () => ({ addDomainLead: vi.fn() }));
vi.mock("~/lib/promotion-notify.server", () => ({ notifyAdminsOfPromotion: vi.fn(async () => undefined) }));
vi.mock("~/lib/membership-status.server", () => ({ writeMembershipStatus: vi.fn() }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "ob", deduped: false })),
  drainNow: vi.fn(),
}));
vi.mock("~/members/lib/group-definitions.server", () => ({
  createGroup: vi.fn(async (a: { name: string }) => ({ id: "g-new", name: a.name })),
  updateGroup: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { grantCoreTitle } from "~/admin/lib/member-roles.server";
import { addDomainLead } from "~/admin/lib/domain-leads.server";
import { writeMembershipStatus } from "~/lib/membership-status.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { createGroup, updateGroup } from "~/members/lib/group-definitions.server";
import {
  BulkActionError,
  addDomainLeadToMembers,
  addMembersToGroup,
  grantCoreTitleToMembers,
  messageMembers,
  parseMemberIds,
  resolveLabMemberIds,
  setMembersStatus,
} from "../bulk-actions.server";
import { BULK_MAX_MEMBERS } from "../bulk-limits";

const db = prisma as any;
const ctx = { actorId: "me" };

beforeEach(() => {
  vi.clearAllMocks();
  db.user.findMany.mockImplementation(async ({ where }: any) => where.id.in.map((id: string) => ({ id })));
});

describe("parseMemberIds", () => {
  it("dedupes and drops junk, and tolerates bad json", () => {
    expect(parseMemberIds('["a","a",1,"","b"]')).toEqual(["a", "b"]);
    expect(parseMemberIds("nope")).toEqual([]);
    expect(parseMemberIds(null)).toEqual([]);
    expect(parseMemberIds('{"a":1}')).toEqual([]);
  });
});

describe("resolveLabMemberIds", () => {
  it("rejects an empty or oversized selection", async () => {
    await expect(resolveLabMemberIds([])).rejects.toBeInstanceOf(BulkActionError);
    await expect(resolveLabMemberIds(Array.from({ length: BULK_MAX_MEMBERS + 1 }, (_, i) => `u${i}`))).rejects.toThrow(
      /up to/,
    );
  });

  it("keeps only lab members", async () => {
    db.user.findMany.mockResolvedValue([{ id: "a" }]);
    expect(await resolveLabMemberIds(["a", "outsider"])).toEqual(["a"]);
    expect(db.user.findMany.mock.calls[0][0].where.daliMember).toEqual({ isNot: null });
  });

  it("rejects when nobody is a lab member", async () => {
    db.user.findMany.mockResolvedValue([]);
    await expect(resolveLabMemberIds(["x"])).rejects.toThrow(/lab members/);
  });
});

describe("addMembersToGroup", () => {
  const group = { id: "g1", name: "Crew", type: "Static", systemKey: null, archivedAt: null, staticMemberIds: ["a"] };

  it("appends only people not already in the group", async () => {
    db.groupDefinition.findUnique.mockResolvedValue(group);
    const out = await addMembersToGroup({ ...ctx, manageAllGroups: true, memberIds: ["a", "b"], groupId: "g1" });
    expect(out).toEqual({ groupId: "g1", groupName: "Crew", added: 1 });
    expect(updateGroup).toHaveBeenCalledWith(expect.objectContaining({ groupId: "g1", staticMemberIds: ["a", "b"] }));
  });

  it("writes nothing when everyone is already in", async () => {
    db.groupDefinition.findUnique.mockResolvedValue(group);
    expect((await addMembersToGroup({ ...ctx, manageAllGroups: true, memberIds: ["a"], groupId: "g1" })).added).toBe(0);
    expect(updateGroup).not.toHaveBeenCalled();
  });

  it("lets someone in the group add people to it", async () => {
    db.groupDefinition.findUnique.mockResolvedValue({ ...group, staticMemberIds: ["me"] });
    await addMembersToGroup({ ...ctx, manageAllGroups: false, memberIds: ["b"], groupId: "g1" });
    expect(updateGroup).toHaveBeenCalledWith(expect.objectContaining({ staticMemberIds: ["me", "b"] }));
  });

  it("refuses someone outside the group who isn't Core", async () => {
    db.groupDefinition.findUnique.mockResolvedValue(group);
    await expect(
      addMembersToGroup({ ...ctx, manageAllGroups: false, memberIds: ["me"], groupId: "g1" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(updateGroup).not.toHaveBeenCalled();
  });

  it.each([
    ["dynamic", { type: "Dynamic" }],
    ["system", { systemKey: "core" }],
    ["archived", { archivedAt: new Date() }],
  ])("refuses a %s group", async (_n, over) => {
    db.groupDefinition.findUnique.mockResolvedValue({ ...group, ...over });
    await expect(addMembersToGroup({ ...ctx, manageAllGroups: true, memberIds: ["b"], groupId: "g1" })).rejects.toBeInstanceOf(BulkActionError);
    expect(updateGroup).not.toHaveBeenCalled();
  });

  it("404s on a missing group", async () => {
    db.groupDefinition.findUnique.mockResolvedValue(null);
    await expect(addMembersToGroup({ ...ctx, manageAllGroups: true, memberIds: ["b"], groupId: "nope" })).rejects.toMatchObject({ status: 404 });
  });

  it("creates a new static group from a name", async () => {
    const out = await addMembersToGroup({ ...ctx, manageAllGroups: true, memberIds: ["a", "b"], newGroupName: "  New  " });
    expect(createGroup).toHaveBeenCalledWith(expect.objectContaining({ name: "New", staticMemberIds: ["a", "b"] }));
    expect(out.added).toBe(2);
  });

  it("requires a name for a new group", async () => {
    await expect(addMembersToGroup({ ...ctx, manageAllGroups: true, memberIds: ["a"], newGroupName: " " })).rejects.toThrow(/Name/);
  });
});

describe("messageMembers", () => {
  beforeEach(() => {
    db.outboundMessage.count.mockResolvedValue(0);
    db.user.findUnique.mockResolvedValue({ firstName: "Sam", lastName: "Lee", daliEmail: "sam@dali.edu" });
  });
  const people = (rows: Array<{ id: string; daliEmail: string | null }>) =>
    db.user.findMany.mockImplementation(async ({ select }: any) =>
      select.daliEmail ? rows : rows.map((r) => ({ id: r.id })),
    );

  it("queues one email each with reply-to, escaped body, and skips people with no email", async () => {
    people([
      { id: "a", daliEmail: "a@x.edu" },
      { id: "b", daliEmail: null },
    ]);
    const out = await messageMembers({ ...ctx, memberIds: ["a", "b"], subject: " Hi ", body: "<b>yo</b>" });
    expect(out).toEqual({ queued: 1, skippedNoEmail: 1 });
    const sent = (enqueueOutbound as any).mock.calls[0][0];
    expect(sent).toMatchObject({
      channel: "email",
      target: "a@x.edu",
      subject: "Hi",
      replyTo: "sam@dali.edu",
      createdByUserId: "me",
      eventType: "members.bulk_message",
    });
    expect(sent.bodyHtml).toContain("&lt;b&gt;yo&lt;/b&gt;");
    expect(sent.bodyText).toContain("Sent by Sam Lee");
    expect(drainNow).toHaveBeenCalledWith(["ob"]);
  });

  it("gives every email its own dedup key", async () => {
    people([
      { id: "a", daliEmail: "a@x.edu" },
      { id: "b", daliEmail: "b@x.edu" },
    ]);
    await messageMembers({ ...ctx, memberIds: ["a", "b"], subject: "s", body: "b" });
    const keys = (enqueueOutbound as any).mock.calls.map((c: any) => c[0].dedupKey);
    expect(new Set(keys).size).toBe(2);
  });

  it("needs a subject and a body", async () => {
    await expect(messageMembers({ ...ctx, memberIds: ["a"], subject: " ", body: "x" })).rejects.toThrow(/subject/);
    await expect(messageMembers({ ...ctx, memberIds: ["a"], subject: "x", body: " " })).rejects.toThrow(/message/);
  });

  it("caps recipients per send", async () => {
    await expect(
      messageMembers({ ...ctx, memberIds: Array.from({ length: 101 }, (_, i) => `u${i}`), subject: "s", body: "b" }),
    ).rejects.toThrow(/up to 100/);
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("stops at the daily cap", async () => {
    db.outboundMessage.count.mockResolvedValue(199);
    people([
      { id: "a", daliEmail: "a@x.edu" },
      { id: "b", daliEmail: "b@x.edu" },
    ]);
    await expect(messageMembers({ ...ctx, memberIds: ["a", "b"], subject: "s", body: "b" })).rejects.toMatchObject({
      status: 429,
    });
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });
});

describe("grantCoreTitleToMembers", () => {
  it("grants across the cycle and counts people who already held it", async () => {
    (grantCoreTitle as any).mockResolvedValueOnce({ created: 2, coveredTermIds: [] });
    (grantCoreTitle as any).mockResolvedValueOnce({ created: 0, coveredTermIds: ["t1", "t2"] });
    const out = await grantCoreTitleToMembers({ ...ctx, memberIds: ["a", "b"], leadTitle: " Chair " });
    expect(out).toEqual({ granted: 1, alreadyHad: 1 });
    expect(grantCoreTitle).toHaveBeenCalledWith(expect.objectContaining({ userId: "a", leadTitle: "Chair", termIds: ["t1", "t2"] }));
  });

  it("requires a title", async () => {
    await expect(grantCoreTitleToMembers({ ...ctx, memberIds: ["a"], leadTitle: " " })).rejects.toThrow(/title/);
  });
});

describe("addDomainLeadToMembers", () => {
  it("adds each person for the current term", async () => {
    db.domain.findUnique.mockResolvedValue({ id: "d1" });
    expect(await addDomainLeadToMembers({ ...ctx, memberIds: ["a", "b"], domainId: "d1" })).toEqual({ added: 2 });
    expect(addDomainLead).toHaveBeenCalledWith(expect.objectContaining({ userId: "b", domainId: "d1", termId: "t1" }));
  });

  it("rejects an unknown or missing domain", async () => {
    db.domain.findUnique.mockResolvedValue(null);
    await expect(addDomainLeadToMembers({ ...ctx, memberIds: ["a"], domainId: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(addDomainLeadToMembers({ ...ctx, memberIds: ["a"], domainId: "" })).rejects.toThrow(/domain/);
  });
});

describe("setMembersStatus", () => {
  it("overrides and writes status for people who change, and counts only real changes", async () => {
    db.user.findMany.mockImplementation(async ({ select }: any) =>
      select.membershipStatus
        ? [
            { id: "a", membershipStatus: "Active", membershipStatusOverride: null },
            { id: "b", membershipStatus: "Alumni", membershipStatusOverride: "Alumni" },
          ]
        : [{ id: "a" }, { id: "b" }],
    );
    expect(await setMembersStatus({ ...ctx, memberIds: ["a", "b"], status: "Alumni" })).toEqual({ changed: 1 });
    expect(writeMembershipStatus).toHaveBeenCalledTimes(1);
    expect(writeMembershipStatus).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "a", from: "Active", to: "Alumni" }),
      expect.anything(),
    );
  });
});
