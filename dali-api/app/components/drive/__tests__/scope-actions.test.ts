import { describe, expect, it, vi } from "vitest";

vi.mock("~/components/notebooks/notebook-requests", () => ({ notebookRequest: vi.fn(), sendJson: vi.fn() }));

import type { DriveItem } from "~/drive/lib/drive.server";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import { formPlacement, groupRootBlock, isReadOnlyForAlumni, resolveWorkspaceId, scopeKindOf } from "../scope-actions";

const node = (id: string, parentFolderId: string | null) => ({ id, parentFolderId }) as DriveItem;

describe("scopeKindOf", () => {
  it("names the fixed scopes", () => {
    expect(scopeKindOf("mine")).toBe("mine");
    expect(scopeKindOf("lab")).toBe("lab");
    expect(scopeKindOf("projects")).toBe("projects-group");
    expect(scopeKindOf("projects-all")).toBe("projects-group");
    expect(scopeKindOf("education")).toBe("education-group");
  });

  it("treats any other id as a project drive", () => {
    expect(scopeKindOf("proj-123")).toBe("project");
  });
});

describe("resolveWorkspaceId", () => {
  const items = [node("ws", null), node("a", "ws"), node("b", "a")];

  it("returns null with no folder", () => {
    expect(resolveWorkspaceId(items, null)).toBeNull();
  });

  it("walks up to the top-level node", () => {
    expect(resolveWorkspaceId(items, "b")).toBe("ws");
    expect(resolveWorkspaceId(items, "ws")).toBe("ws");
  });

  it("returns null for an unknown folder and survives a cycle", () => {
    expect(resolveWorkspaceId(items, "missing")).toBeNull();
    expect(resolveWorkspaceId([node("x", "y"), node("y", "x")], "x")).toBeNull();
  });
});

describe("isReadOnlyForAlumni", () => {
  it("makes the lab drive read-only for alumni only", () => {
    expect(isReadOnlyForAlumni(true, "lab")).toBe(true);
    expect(isReadOnlyForAlumni(false, "lab")).toBe(false);
  });

  it("leaves other drives alone", () => {
    expect(isReadOnlyForAlumni(true, "mine")).toBe(false);
    expect(isReadOnlyForAlumni(true, "proj-1")).toBe(false);
  });
});

describe("groupRootBlock", () => {
  const items = [node("ws", null), node("a", "ws")];

  it("blocks the top of the Projects and Education groups with a reason", () => {
    expect(groupRootBlock({ id: "projects", items }, null)).toBe("Open a project first");
    expect(groupRootBlock({ id: "projects-all", items }, null)).toBe("Open a project first");
    expect(groupRootBlock({ id: "education", items }, null)).toBe("Open a course first");
  });

  it("allows creating inside a project or course", () => {
    expect(groupRootBlock({ id: "projects", items }, "a")).toBeNull();
    expect(groupRootBlock({ id: "education", items }, "ws")).toBeNull();
  });

  it("never blocks an ordinary drive", () => {
    for (const id of ["mine", "lab", "core", "proj-1"]) expect(groupRootBlock({ id, items: [] }, null)).toBeNull();
  });
});

describe("formPlacement", () => {
  const scope = (id: string, rootFolderId: string | null = null, items: DriveItem[] = []) =>
    ({ id, label: id, iconEmoji: null, items, rootFolderId }) as unknown as DriveTreeScope;

  it("names My Drive at its top level instead of leaving the form to default to Lab", () => {
    expect(formPlacement(scope("mine"), null)).toEqual({ folderPageId: null, workspaceType: "Member" });
  });

  it("names a project at its top level", () => {
    expect(formPlacement(scope("proj-1"), null)).toEqual({
      folderPageId: null,
      workspaceType: "Project",
      workspaceId: "proj-1",
    });
  });

  it("files into the folder being viewed, and into the Core root at the Core top level", () => {
    expect(formPlacement(scope("lab"), "f1")).toEqual({ folderPageId: "f1", workspaceType: "Lab" });
    expect(formPlacement(scope("core", "core-root"), null)).toEqual({ folderPageId: "core-root", workspaceType: "Core" });
  });

  it("resolves the project inside the Projects group, treating the project folder as the top level", () => {
    const items = [node("p1", null), node("sub", "p1")];
    expect(formPlacement(scope("projects", null, items), "p1")).toEqual({
      folderPageId: null,
      workspaceType: "Project",
      workspaceId: "p1",
    });
    expect(formPlacement(scope("projects", null, items), "sub")).toEqual({
      folderPageId: "sub",
      workspaceType: "Project",
      workspaceId: "p1",
    });
  });

  it("resolves the course inside Education the same way", () => {
    const items = [node("o1", null), node("sub", "o1")];
    expect(formPlacement(scope("education", null, items), "o1")).toEqual({
      folderPageId: null,
      workspaceType: "EducationOffering",
      workspaceId: "o1",
    });
    expect(formPlacement(scope("education", null, items), "sub")).toMatchObject({ folderPageId: "sub", workspaceId: "o1" });
  });

  it("names no drive at the top of a group", () => {
    expect(formPlacement(scope("projects"), null)).toEqual({ folderPageId: null });
  });
});
