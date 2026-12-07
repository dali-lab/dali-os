import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { setPagePinned } from "../page-pin.server";

const db = prisma as any;
const request = new Request("http://x");
const base = { pageId: "p1", actorId: "u1", workspaceType: "Project", workspaceId: "proj1", request };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.page.update.mockResolvedValue({});
});

describe("setPagePinned", () => {
  it("pins and emits document.pin_changed with the workspace in audit metadata", async () => {
    await setPagePinned({ ...base, pinned: true });
    expect(db.page.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { pinnedAt: expect.any(Date) } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "document.pin_changed",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { pinned: true },
      auditMetadata: { workspaceType: "Project", projectId: "proj1" },
      request,
    });
  });

  it("unpins by clearing pinnedAt", async () => {
    await setPagePinned({ ...base, pinned: false });
    expect(db.page.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { pinnedAt: null } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { pinned: false } });
  });

  it("emits nothing when the write throws", async () => {
    db.page.update.mockRejectedValue(new Error("db"));
    await expect(setPagePinned({ ...base, pinned: true })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    await setPagePinned({ ...base, pinned: true }, db);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledOnce();
  });
});
