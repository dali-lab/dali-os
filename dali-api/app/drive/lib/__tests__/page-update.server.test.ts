import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { setDefaultMeetingNoteTemplate, setPageVisibility, updatePage } from "../page-update.server";

const db = prisma as any;
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.page.update.mockResolvedValue({ id: "p1", title: "T" });
});

describe("updatePage", () => {
  it("writes and emits document.updated naming only the metadata fields changed", async () => {
    const row = await updatePage({ pageId: "p1", actorId: "u1", request, data: { title: "New", iconEmoji: null, lastEditedById: "u1" } });
    expect(row).toEqual({ id: "p1", title: "T" });
    expect(db.page.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { title: "New", iconEmoji: null, lastEditedById: "u1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "document.updated",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { fields: ["title", "iconEmoji"] },
      request,
    });
  });

  it("does not emit for a write that touches no tracked field", async () => {
    await updatePage({ pageId: "p1", actorId: "u1", data: { lastEditedById: "u1" } });
    expect(db.page.update).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("is a system event without an actor", async () => {
    await updatePage({ pageId: "p1", actorId: null, data: { pinnedAt: null } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ actor: { kind: "system" } }));
  });

  it("emits nothing when the write throws, and uses a passed transaction", async () => {
    db.page.update.mockRejectedValueOnce(new Error("boom"));
    await expect(updatePage({ pageId: "p1", actorId: "u1", data: { title: "x" } })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    const tx = { page: { update: vi.fn().mockResolvedValue({ id: "p1" }) } } as any;
    await updatePage({ pageId: "p1", actorId: "u1", data: { title: "x" } }, tx);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "document.updated" }));
  });
});

describe("setPageVisibility", () => {
  it.each([
    ["partnerVisible", "page.partner-visibility"],
    ["publicVisible", "page.public-visibility"],
    ["profileVisible", "note.visibility"],
  ] as const)("emits document.visibility_changed and audits %s as %s after commit", async (field, action) => {
    await setPageVisibility({ pageId: "p1", field, value: true, actorId: "u1", request, auditMetadata: { projectId: "pr1" } });
    expect(db.page.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { [field]: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "document.visibility_changed",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { field, value: true },
      request,
    });
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action,
      userId: "u1",
      targetId: "p1",
      metadata: { [field]: true, projectId: "pr1" },
      request,
    });
    expect(vi.mocked(logAuditEvent).mock.invocationCallOrder[0]).toBeGreaterThan(db.$transaction.mock.invocationCallOrder[0]);
  });

  it("neither emits nor audits when the write throws", async () => {
    db.page.update.mockRejectedValue(new Error("boom"));
    await expect(setPageVisibility({ pageId: "p1", field: "publicVisible", value: false, actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});

describe("setDefaultMeetingNoteTemplate", () => {
  it("clears the previous holder before setting this page, in one transaction", async () => {
    db.page.findMany.mockResolvedValue([{ id: "old" }]);
    await setDefaultMeetingNoteTemplate({ pageId: "p1", meetingType: "Team", actorId: "u1" });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.page.findMany).toHaveBeenCalledWith({
      where: { defaultMeetingNoteFor: "Team", id: { not: "p1" } },
      select: { id: true },
    });
    expect(db.page.update).toHaveBeenNthCalledWith(1, { where: { id: "old" }, data: { defaultMeetingNoteFor: null } });
    expect(db.page.update).toHaveBeenNthCalledWith(2, { where: { id: "p1" }, data: { defaultMeetingNoteFor: "Team" } });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenLastCalledWith(db, expect.objectContaining({ entityId: "p1", data: { fields: ["defaultMeetingNoteFor"] } }));
  });
});
