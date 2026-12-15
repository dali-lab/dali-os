import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn(), isLabMember: vi.fn(), isCurrentMember: vi.fn() }));
vi.mock("~/members/lib/bulk-actions.server", async () => {
  class BulkActionError extends Error {
    constructor(m: string, readonly status = 400) {
      super(m);
    }
  }
  return {
    BulkActionError,
    parseMemberIds: (v: unknown) => (typeof v === "string" ? JSON.parse(v) : []),
    addMembersToGroup: vi.fn(async () => ({ groupId: "g", groupName: "G", added: 1 })),
    messageMembers: vi.fn(async () => ({ queued: 1, skippedNoEmail: 0 })),
    grantCoreTitleToMembers: vi.fn(async () => ({ granted: 1, alreadyHad: 0 })),
    addDomainLeadToMembers: vi.fn(async () => ({ added: 1 })),
    setMembersStatus: vi.fn(async () => ({ changed: 1 })),
  };
});

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { isAdmin, isCore, isCurrentMember } from "~/lib/roles";
import * as bulk from "~/members/lib/bulk-actions.server";
import { action } from "../members.bulk";

const post = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return action({ request: new Request("http://x/members/bulk", { method: "POST", body: fd }) } as any);
};
const asJson = async (r: any) => ({ status: r.status, body: await r.json() });

beforeEach(() => {
  vi.clearAllMocks();
  (requireAuth as any).mockResolvedValue({ ok: true, user: { sub: "me" } });
  (isLabMemberSession as any).mockResolvedValue(true);
  (isCore as any).mockResolvedValue(false);
  (isAdmin as any).mockResolvedValue(false);
  (isCurrentMember as any).mockResolvedValue(true);
});

describe("members bulk action", () => {
  it("passes the auth failure through", async () => {
    (requireAuth as any).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) });
    expect((await post({ intent: "message" })).status).toBe(401);
  });

  it("blocks non-members", async () => {
    (isLabMemberSession as any).mockResolvedValue(false);
    expect((await post({ intent: "add-to-group", memberIds: "[]" })).status).toBe(403);
    expect(bulk.addMembersToGroup).not.toHaveBeenCalled();
  });

  it("lets any member send a message", async () => {
    const out = await asJson(await post({ intent: "message", memberIds: '["a"]', subject: "s", body: "b" }));
    expect(out.status).toBe(200);
    expect(out.body.ok).toBe(true);
  });

  it.each([
    ["an existing group", { groupId: "g" }],
    ["a new group", { newGroupName: "Mine" }],
  ])("keeps adding to %s from the alumni view", async (_label, fields) => {
    (isCurrentMember as any).mockResolvedValue(false);
    expect((await post({ intent: "add-to-group", memberIds: '["me"]', ...fields })).status).toBe(403);
    expect(bulk.addMembersToGroup).not.toHaveBeenCalled();
  });

  it.each([
    ["a current member", false],
    ["Core", true],
  ])("lets %s add people, passing whether they can change every group", async (_label, core) => {
    (isCore as any).mockResolvedValue(core);
    const out = await asJson(await post({ intent: "add-to-group", memberIds: '["a"]', groupId: "g" }));
    expect(out).toEqual({ status: 200, body: { ok: true, groupId: "g", groupName: "G", added: 1 } });
    expect(bulk.addMembersToGroup).toHaveBeenCalledWith(
      expect.objectContaining({ memberIds: ["a"], groupId: "g", manageAllGroups: core }),
    );
  });

  it.each(["core-title", "domain-lead", "set-status"])("keeps %s from members who are not Core", async (intent) => {
    expect((await post({ intent, memberIds: '["a"]', status: "Alumni" })).status).toBe(403);
    expect(bulk.grantCoreTitleToMembers).not.toHaveBeenCalled();
    expect(bulk.addDomainLeadToMembers).not.toHaveBeenCalled();
    expect(bulk.setMembersStatus).not.toHaveBeenCalled();
  });

  it.each(["core-title", "domain-lead"])("keeps %s from a Core member who is not an Admin", async (intent) => {
    (isCore as any).mockResolvedValue(true);
    expect((await post({ intent, memberIds: '["a"]', leadTitle: "Chair", domainId: "d1" })).status).toBe(403);
    expect(bulk.grantCoreTitleToMembers).not.toHaveBeenCalled();
    expect(bulk.addDomainLeadToMembers).not.toHaveBeenCalled();
  });

  it("lets an Admin add Core titles and domain leads", async () => {
    (isCore as any).mockResolvedValue(true);
    (isAdmin as any).mockResolvedValue(true);
    expect((await asJson(await post({ intent: "core-title", memberIds: '["a"]', leadTitle: "Chair" }))).body.granted).toBe(1);
    expect((await asJson(await post({ intent: "domain-lead", memberIds: '["a"]', domainId: "d1" }))).body.added).toBe(1);
  });

  it("lets Core change status", async () => {
    (isCore as any).mockResolvedValue(true);
    expect((await asJson(await post({ intent: "set-status", memberIds: '["a"]', status: "Alumni" }))).body.changed).toBe(1);
    expect(bulk.setMembersStatus).toHaveBeenCalledWith(expect.objectContaining({ memberIds: ["a"], status: "Alumni" }));
  });

  it("rejects a bad status value", async () => {
    (isCore as any).mockResolvedValue(true);
    expect((await post({ intent: "set-status", memberIds: '["a"]', status: "Banned" })).status).toBe(400);
    expect(bulk.setMembersStatus).not.toHaveBeenCalled();
  });

  it("turns a BulkActionError into its status and message", async () => {
    (bulk.messageMembers as any).mockRejectedValueOnce(new (bulk as any).BulkActionError("Add a subject.", 400));
    expect(await asJson(await post({ intent: "message", memberIds: '["a"]' }))).toEqual({
      status: 400,
      body: { error: "Add a subject." },
    });
  });

  it("rejects an unknown intent", async () => {
    expect((await post({ intent: "wat" })).status).toBe(400);
  });
});
