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
import { createPage } from "../page-create.server";

const db = prisma as any;
const actor = { kind: "member" as const, userId: "u1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.page.create.mockResolvedValue({ id: "p1" });
});

describe("createPage", () => {
  it("creates the page and emits document.created with where it landed", async () => {
    const data = { workspaceType: "Project" as const, workspaceId: "pr1", title: "Plan", kind: "Folder" as const, parentPageId: "f1", createdById: "u1" };
    expect(await createPage({ data, actor })).toEqual({ id: "p1" });
    expect(db.page.create).toHaveBeenCalledWith({ data, select: { id: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "document.created",
      entityId: "p1",
      actor,
      data: { pageKind: "Folder", workspaceType: "Project", workspaceId: "pr1", parentPageId: "f1" },
      request: undefined,
    });
  });

  it("defaults to a top-level document and never puts the title in the event", async () => {
    await createPage({ data: { workspaceType: "Lab", title: "Secret plans", createdById: "u1" }, actor });
    const args = vi.mocked(emit).mock.calls[0][1] as any;
    expect(args.data).toEqual({ pageKind: "FreeForm", workspaceType: "Lab", workspaceId: null, parentPageId: null });
    expect(JSON.stringify(args)).not.toContain("Secret");
  });

  it("emits nothing when the insert throws", async () => {
    db.page.create.mockRejectedValue(new Error("boom"));
    await expect(createPage({ data: { workspaceType: "Lab", title: "x", createdById: "u1" }, actor })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { page: { create: vi.fn().mockResolvedValue({ id: "p2" }) } } as any;
    expect(await createPage({ data: { workspaceType: "Lab", title: "x", createdById: "u1" }, actor }, tx)).toEqual({ id: "p2" });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "p2" }));
  });

  it("lets the system be the actor", async () => {
    await createPage({ data: { workspaceType: "Lab", title: "x", createdById: "u1" }, actor: { kind: "system" } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ actor: { kind: "system" } }));
  });
});
