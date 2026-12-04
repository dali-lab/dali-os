import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/page-share-access.server", () => ({
  canManageSharing: vi.fn().mockResolvedValue(true),
}));
vi.mock("~/forms/lib/form-page.server", () => ({
  createForm: vi.fn(),
  renameForm: vi.fn(),
  moveForm: vi.fn(),
  deleteForm: vi.fn(),
  setFormAudience: vi.fn(),
  setFormArchived: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { runFormsAction } from "~/forms/lib/forms-data";
import { setFormAudience } from "~/forms/lib/form-page.server";
import { canManageSharing } from "~/lib/page-share-access.server";

const mockPrisma = prisma as unknown as {
  form: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  page: { findUnique: ReturnType<typeof vi.fn> };
  groupDefinition: { findMany: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
};

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

const PAGE = {
  id: "form-1",
  workspaceType: "Lab",
  workspaceId: null,
  createdById: "user-1",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(canManageSharing).mockResolvedValue(true);
  mockPrisma.page.findUnique.mockResolvedValue(PAGE);
  mockPrisma.term.findMany.mockResolvedValue([]);
});

describe("runFormsAction update-form-audience", () => {
  it("sets a non-Groups audience and clears any stored group ids", async () => {
    const res = await runFormsAction(
      fd({ intent: "update-form-audience", id: "form-1", audience: "Public" }),
      "user-1",
    );

    expect(res).toEqual({ ok: true });
    expect(setFormAudience).toHaveBeenCalledWith("form-1", "Public", [], "user-1", { request: undefined });
    // No group validation needed off the Groups path.
    expect(mockPrisma.groupDefinition.findMany).not.toHaveBeenCalled();
  });

  it("sets a Groups audience with validated group ids", async () => {
    mockPrisma.groupDefinition.findMany.mockResolvedValue([
      { id: "g1", archivedAt: null, boundTermIds: [] },
      { id: "g2", archivedAt: null, boundTermIds: [] },
    ]);

    const res = await runFormsAction(
      fd({
        intent: "update-form-audience",
        id: "form-1",
        audience: "Groups",
        groupIds: '["g1","g2"]',
      }),
      "user-1",
    );

    expect(res).toEqual({ ok: true });
    expect(setFormAudience).toHaveBeenCalledWith("form-1", "Groups", ["g1", "g2"], "user-1", { request: undefined });
  });

  it("rejects Groups with no groups selected", async () => {
    const res = await runFormsAction(
      fd({
        intent: "update-form-audience",
        id: "form-1",
        audience: "Groups",
        groupIds: "[]",
      }),
      "user-1",
    );
    expect(res).toEqual({ error: "Select at least one group.", status: 400 });
    expect(setFormAudience).not.toHaveBeenCalled();
  });

  it("rejects missing and archived groups", async () => {
    mockPrisma.groupDefinition.findMany.mockResolvedValue([
      { id: "g1", archivedAt: new Date("2026-01-01"), boundTermIds: [] },
    ]);
    const archived = await runFormsAction(
      fd({
        intent: "update-form-audience",
        id: "form-1",
        audience: "Groups",
        groupIds: '["g1"]',
      }),
      "user-1",
    );
    expect(archived).toMatchObject({ status: 400 });

    mockPrisma.groupDefinition.findMany.mockResolvedValue([]);
    const missing = await runFormsAction(
      fd({
        intent: "update-form-audience",
        id: "form-1",
        audience: "Groups",
        groupIds: '["ghost"]',
      }),
      "user-1",
    );
    expect(missing).toMatchObject({ status: 400 });
    expect(setFormAudience).not.toHaveBeenCalled();
  });

  it("rejects malformed groupIds JSON and bad audience values", async () => {
    const malformed = await runFormsAction(
      fd({
        intent: "update-form-audience",
        id: "form-1",
        audience: "Groups",
        groupIds: "[oops",
      }),
      "user-1",
    );
    expect(malformed).toEqual({ error: "Invalid input", status: 400 });

    const badEnum = await runFormsAction(
      fd({
        intent: "update-form-audience",
        id: "form-1",
        audience: "Everyone",
      }),
      "user-1",
    );
    expect(badEnum).toEqual({ error: "Invalid input", status: 400 });
  });

  it("403s someone who can't manage the form's sharing", async () => {
    // Edit access on the questions isn't enough: the audience rewrites the
    // page's general access and group shares, the Share dialog's power.
    vi.mocked(canManageSharing).mockResolvedValue(false);
    const res = await runFormsAction(
      fd({ intent: "update-form-audience", id: "form-1", audience: "Public" }),
      "user-1",
    );
    expect(res).toMatchObject({ status: 403 });
    expect(setFormAudience).not.toHaveBeenCalled();
    expect(canManageSharing).toHaveBeenCalledWith(PAGE, "user-1");
  });

  it("404s an unknown form", async () => {
    mockPrisma.page.findUnique.mockResolvedValue(null);
    const res = await runFormsAction(
      fd({ intent: "update-form-audience", id: "ghost", audience: "Public" }),
      "user-1",
    );
    expect(res).toEqual({ error: "Not found", status: 404 });
  });
});
