import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/forms/lib/form-page.server", () => ({
  createForm: vi.fn(),
  renameForm: vi.fn(),
  deleteForm: vi.fn(),
  setFormAudience: vi.fn(),
  setFormArchived: vi.fn(),
  setFormIcon: vi.fn(),
}));
vi.mock("~/drive/lib/drive-items.server", () => ({ createItem: vi.fn() }));
vi.mock("~/forms/lib/form-usages.server", () => ({
  formDeletionBlockers: vi.fn(),
  formUsages: vi.fn(),
  managingUsage: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { runFormsAction } from "~/forms/lib/forms-data";
import { deleteForm, renameForm, setFormIcon } from "~/forms/lib/form-page.server";
import { createItem } from "~/drive/lib/drive-items.server";
import { formDeletionBlockers, formUsages, managingUsage } from "~/forms/lib/form-usages.server";

const mockPrisma = prisma as unknown as {
  form: { findUnique: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  page: { findFirst: ReturnType<typeof vi.fn> };
};

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(formUsages).mockResolvedValue([]);
  vi.mocked(managingUsage).mockReturnValue(null as never);
  vi.mocked(formDeletionBlockers).mockResolvedValue([]);
  mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1" });
});

describe("runFormsAction create-form", () => {
  const created = { ok: true as const, id: "new-1", title: "Intake" };
  const lastCall = () => vi.mocked(createItem).mock.calls[0][0];

  beforeEach(() => vi.mocked(createItem).mockResolvedValue(created));

  it("creates the form through the one item service, not prisma.form.create", async () => {
    const res = await runFormsAction(
      fd({ intent: "create-form", name: "Intake", folderPageId: "folder-1" }),
      "user-1",
    );

    expect(res).toEqual({ ok: true, formId: "new-1" });
    expect(createItem).toHaveBeenCalledWith({
      kind: "Form",
      title: "Intake",
      folderId: "folder-1",
      drive: null,
      userId: "user-1",
      request: undefined,
    });
    expect(mockPrisma.form.create).not.toHaveBeenCalled();
  });

  it("creates in the lab Drive when no folder and no drive are given", async () => {
    await runFormsAction(fd({ intent: "create-form", name: "Intake" }), "user-1");
    expect(lastCall()).toMatchObject({ folderId: null, drive: { workspaceType: "Lab", workspaceId: null } });
  });

  it("creates at the top of My Drive in the caller's own drive", async () => {
    await runFormsAction(fd({ intent: "create-form", name: "Intake", workspaceType: "Member" }), "user-1");
    expect(lastCall()).toMatchObject({ folderId: null, drive: { workspaceType: "Member", workspaceId: "user-1" } });
  });

  it("ignores a workspace id sent for My Drive", async () => {
    await runFormsAction(fd({ intent: "create-form", name: "Intake", workspaceType: "Member", workspaceId: "someone-else" }), "user-1");
    expect(lastCall().drive).toEqual({ workspaceType: "Member", workspaceId: "user-1" });
  });

  it("creates at the top of a project in that project", async () => {
    await runFormsAction(fd({ intent: "create-form", name: "Intake", workspaceType: "Project", workspaceId: "p1" }), "user-1");
    expect(lastCall().drive).toEqual({ workspaceType: "Project", workspaceId: "p1" });
  });

  it("creates at the top of a course in that course", async () => {
    await runFormsAction(fd({ intent: "create-form", name: "Intake", workspaceType: "EducationOffering", workspaceId: "o1" }), "user-1");
    expect(lastCall()).toMatchObject({ folderId: null, drive: { workspaceType: "EducationOffering", workspaceId: "o1" } });
  });

  it.each(["Project", "EducationOffering"])("refuses a %s form without saying which one", async (workspaceType) => {
    const res = await runFormsAction(fd({ intent: "create-form", name: "Intake", workspaceType }), "user-1");
    expect(res).toMatchObject({ status: 400 });
    expect(createItem).not.toHaveBeenCalled();
  });

  it("passes on the service's refusal with its status", async () => {
    vi.mocked(createItem).mockResolvedValue({ ok: false, status: 403, error: "You can't put things in that folder" });
    const res = await runFormsAction(fd({ intent: "create-form", name: "Intake", folderPageId: "f" }), "user-1");
    expect(res).toEqual({ error: "You can't put things in that folder", status: 403 });
  });
});

describe("runFormsAction rename-form", () => {
  it("renames through the helper so the page title follows", async () => {
    const res = await runFormsAction(fd({ intent: "rename-form", id: "form-1", name: "Renamed" }), "user-1");
    expect(res).toEqual({ ok: true });
    expect(renameForm).toHaveBeenCalledWith("form-1", "Renamed", "user-1", { request: undefined });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
  });

  it("404s an unknown form", async () => {
    mockPrisma.form.findUnique.mockResolvedValue(null);
    const res = await runFormsAction(fd({ intent: "rename-form", id: "ghost", name: "x" }), "user-1");
    expect(res).toEqual({ error: "Not found", status: 404 });
    expect(renameForm).not.toHaveBeenCalled();
  });
});

describe("runFormsAction set-form-icon", () => {
  it("sets the icon on the form's page", async () => {
    const res = await runFormsAction(fd({ intent: "set-form-icon", id: "form-1", iconEmoji: "📋" }), "user-1");
    expect(res).toEqual({ ok: true });
    expect(setFormIcon).toHaveBeenCalledWith("form-1", "📋", "user-1", { request: undefined });
  });

  it("clears the icon on an empty value", async () => {
    const res = await runFormsAction(fd({ intent: "set-form-icon", id: "form-1", iconEmoji: "  " }), "user-1");
    expect(res).toEqual({ ok: true });
    expect(setFormIcon).toHaveBeenCalledWith("form-1", null, "user-1", { request: undefined });
  });

  it("rejects an icon longer than the reaction emoji limit", async () => {
    const res = await runFormsAction(fd({ intent: "set-form-icon", id: "form-1", iconEmoji: "x".repeat(65) }), "user-1");
    expect(res).toEqual({ error: "Invalid input", status: 400 });
    expect(setFormIcon).not.toHaveBeenCalled();
  });

  it("404s an unknown form", async () => {
    mockPrisma.form.findUnique.mockResolvedValue(null);
    const res = await runFormsAction(fd({ intent: "set-form-icon", id: "ghost", iconEmoji: "📋" }), "user-1");
    expect(res).toEqual({ error: "Not found", status: 404 });
    expect(setFormIcon).not.toHaveBeenCalled();
  });
});

describe("runFormsAction delete-form", () => {
  it("deletes through the helper when nothing depends on the form", async () => {
    const res = await runFormsAction(fd({ intent: "delete-form", id: "form-1" }), "user-1");
    expect(res).toEqual({ ok: true });
    expect(deleteForm).toHaveBeenCalledWith("form-1", "user-1", { request: undefined });
  });

  it("refuses with a 409 while a live surface depends on the form", async () => {
    vi.mocked(formDeletionBlockers).mockResolvedValue(["the 26F application"]);
    const res = await runFormsAction(fd({ intent: "delete-form", id: "form-1" }), "user-1");
    expect(res).toMatchObject({ status: 409 });
    expect(deleteForm).not.toHaveBeenCalled();
  });

  it("404s an unknown form", async () => {
    mockPrisma.form.findUnique.mockResolvedValue(null);
    const res = await runFormsAction(fd({ intent: "delete-form", id: "ghost" }), "user-1");
    expect(res).toEqual({ error: "Not found", status: 404 });
    expect(deleteForm).not.toHaveBeenCalled();
  });
});
