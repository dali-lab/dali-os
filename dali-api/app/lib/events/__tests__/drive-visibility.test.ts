import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getPageAccess: vi.fn(),
  canViewFile: vi.fn(),
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  canListWorkspace: vi.fn(),
}));
vi.mock("~/lib/db.server");
vi.mock("~/drive/lib/page-templates.server", () => ({ canListWorkspace: h.canListWorkspace }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: h.getPageAccess }));
vi.mock("~/lib/fileAccess.server", () => ({ canViewFile: h.canViewFile }));
vi.mock("~/lib/roles", () => ({
  isCore: h.isCore,
  isProjectMember: h.isProjectMember,
  isLabMemberOrAlum: h.isLabMemberOrAlum,
}));

import { prisma } from "~/lib/db.server";
import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const db = prisma as any;
const row = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1", type: "x", entityType: "Page", entityId: "p1", actorId: "u1", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n, ...over,
});
const request = new Request("http://x");
const viewer = { userId: "u2" };

beforeEach(() => {
  vi.clearAllMocks();
  h.isCore.mockResolvedValue(false);
  h.isProjectMember.mockResolvedValue(false);
  h.isLabMemberOrAlum.mockResolvedValue(false);
});

describe("drive-page", () => {
  it("defers to page view access, counting trashed pages", async () => {
    db.page.findUnique.mockResolvedValue({ workspaceType: "Project", workspaceId: "pr1" });
    h.getPageAccess.mockResolvedValue({ canView: true });
    expect(await VISIBILITY["drive-page"]!(row(), viewer, request)).toBe(true);
    expect(h.getPageAccess).toHaveBeenCalledWith("u2", "p1", request, { includeArchived: true });
    h.getPageAccess.mockResolvedValue({ canView: false });
    expect(await VISIBILITY["drive-page"]!(row(), viewer, request)).toBe(false);
  });

  it("keeps a personal note to its owner whatever the share list says", async () => {
    db.page.findUnique.mockResolvedValue({ workspaceType: "Member", workspaceId: "u1" });
    h.getPageAccess.mockResolvedValue({ canView: true });
    expect(await VISIBILITY["drive-page"]!(row(), { userId: "u1" }, request)).toBe(true);
    expect(await VISIBILITY["drive-page"]!(row(), viewer, request)).toBe(false);
    expect(h.getPageAccess).not.toHaveBeenCalled();
  });

  it("hides an event whose page is gone", async () => {
    db.page.findUnique.mockResolvedValue(null);
    expect(await VISIBILITY["drive-page"]!(row(), viewer, request)).toBe(false);
  });
});

describe("drive-file", () => {
  const FILE = { id: "f1", projectId: "pr1", workspaceType: null, workspaceId: null, folderPageId: null, linkAccess: "Restricted", linkPermission: "View" };

  it("defers to file view access", async () => {
    db.projectFile.findUnique.mockResolvedValue(FILE);
    h.canViewFile.mockResolvedValue(true);
    expect(await VISIBILITY["drive-file"]!(row({ entityId: "f1" }), viewer, request)).toBe(true);
    expect(h.canViewFile).toHaveBeenCalledWith("u2", FILE, request);
    h.canViewFile.mockResolvedValue(false);
    expect(await VISIBILITY["drive-file"]!(row({ entityId: "f1" }), viewer, request)).toBe(false);
  });

  it("keeps a personal Drive file to its owner", async () => {
    db.projectFile.findUnique.mockResolvedValue({ ...FILE, projectId: null, workspaceType: "Member", workspaceId: "u1" });
    h.canViewFile.mockResolvedValue(true);
    expect(await VISIBILITY["drive-file"]!(row({ entityId: "f1" }), { userId: "u1" }, request)).toBe(true);
    expect(await VISIBILITY["drive-file"]!(row({ entityId: "f1" }), viewer, request)).toBe(false);
  });

  it("hides an event whose file is gone", async () => {
    db.projectFile.findUnique.mockResolvedValue(null);
    expect(await VISIBILITY["drive-file"]!(row({ entityId: "f1" }), viewer, request)).toBe(false);
  });
});

describe("drive-gone", () => {
  const gone = (data: Record<string, unknown>, over: Partial<EventRow> = {}) => row({ data, ...over });

  it("keeps a personal item's deletion to its owner", async () => {
    const event = gone({ workspaceType: "Member", workspaceId: "u1" }, { actorId: "u1" });
    expect(await VISIBILITY["drive-gone"]!(event, { userId: "u1" }, request)).toBe(true);
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["drive-gone"]!(event, viewer, request)).toBe(false);
  });

  it("shows the actor and Core any other deletion", async () => {
    const event = gone({ workspaceType: "Lab", workspaceId: null });
    expect(await VISIBILITY["drive-gone"]!(event, { userId: "u1" }, request)).toBe(true);
    h.isCore.mockResolvedValue(true);
    expect(await VISIBILITY["drive-gone"]!(event, viewer, request)).toBe(true);
  });

  it("shows project members a project deletion", async () => {
    h.isProjectMember.mockResolvedValue(true);
    expect(await VISIBILITY["drive-gone"]!(gone({ workspaceType: "Project", workspaceId: "pr1" }), viewer, request)).toBe(true);
    expect(h.isProjectMember).toHaveBeenCalledWith("u2", "pr1");
    expect(await VISIBILITY["drive-gone"]!(gone({ workspaceType: null, workspaceId: null, projectId: "pr2" }), viewer, request)).toBe(true);
    expect(h.isProjectMember).toHaveBeenCalledWith("u2", "pr2");
  });

  it("shows lab members a lab deletion and nobody else a course deletion", async () => {
    h.isLabMemberOrAlum.mockResolvedValue(true);
    expect(await VISIBILITY["drive-gone"]!(gone({ workspaceType: "Lab", workspaceId: null }), viewer, request)).toBe(true);
    expect(await VISIBILITY["drive-gone"]!(gone({ workspaceType: "EducationOffering", workspaceId: "o1" }), viewer, request)).toBe(false);
  });
});

describe("drive-slide-template", () => {
  it("follows who can list templates in the workspace named in the event, even after the row is gone", async () => {
    h.canListWorkspace.mockResolvedValue(true);
    const event = row({ entityType: "SlideTemplate", data: { workspaceType: "Project", workspaceId: "pr1" } });
    expect(await VISIBILITY["drive-slide-template"]!(event, viewer, request)).toBe(true);
    expect(h.canListWorkspace).toHaveBeenCalledWith("u2", "Project", "pr1");
    h.canListWorkspace.mockResolvedValue(false);
    expect(await VISIBILITY["drive-slide-template"]!(event, viewer, request)).toBe(false);
  });

  it("hides a template whose workspace is not Lab or Project", async () => {
    const event = row({ entityType: "SlideTemplate", data: { workspaceType: "Member", workspaceId: "u1" } });
    expect(await VISIBILITY["drive-slide-template"]!(event, viewer, request)).toBe(false);
    expect(h.canListWorkspace).not.toHaveBeenCalled();
  });
});
