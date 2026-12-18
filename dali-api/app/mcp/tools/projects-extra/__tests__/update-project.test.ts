import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/groups.server", () => ({ ensureProjectGroup: vi.fn() }));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { ensureProjectGroup } from "~/lib/groups.server";
import { emit } from "~/lib/events/emit.server";
import { runUpdateProject, UPDATE_PROJECT_TOOL, UpdateProjectError } from "~/mcp/tools/projects-extra/update-project";

const mockPrisma = prisma as unknown as {
  project: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction.mockImplementation(
    (fn: (tx: unknown) => unknown) => fn(prisma),
  );
});

describe("update_project", () => {
  it("requires mcp:write scope", () => {
    expect(UPDATE_PROJECT_TOOL.requiredScope).toBe("mcp:write");
  });

  it("rejects callers without project edit access", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(
      runUpdateProject("u1", { projectId: "p1", name: "Test" }),
    ).rejects.toMatchObject({ name: "UpdateProjectError", status: 403 });
  });

  it("rejects when project is not found", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(
      runUpdateProject("u1", { projectId: "nope", name: "x" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("lets a project member set deploymentUrlPartnerVisible", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u1", { projectId: "p1", deploymentUrlPartnerVisible: true });
    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { deploymentUrlPartnerVisible: true },
    });
    expect(UPDATE_PROJECT_TOOL.inputSchema.properties.deploymentUrlPartnerVisible).toMatchObject({ type: "boolean" });
  });

  it("lets a project member replace and clear the design links", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u1", {
      projectId: "p1",
      figmaUrls: [],
      paperUrls: [" https://paper.design/file/a ", ""],
      magicPatternsUrls: ["https://www.magicpatterns.com/c/x"],
    });
    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        figmaUrls: [],
        paperUrls: ["https://paper.design/file/a"],
        magicPatternsUrls: ["https://www.magicpatterns.com/c/x"],
      },
    });
    for (const field of ["figmaUrls", "paperUrls", "magicPatternsUrls"] as const) {
      expect(UPDATE_PROJECT_TOOL.inputSchema.properties[field]).toMatchObject({ type: "array", items: { type: "string" } });
    }
  });

  it("emits project.updated attributed to the caller", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u1", { projectId: "p1", deploymentUrlPartnerVisible: true });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "project.updated",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { fields: ["deploymentUrlPartnerVisible"] },
      request: undefined,
    });
  });

  it("rejects invalid status", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await expect(
      runUpdateProject("u1", { projectId: "p1", status: "Deleted" }),
    ).rejects.toBeInstanceOf(UpdateProjectError);
  });

  it("rejects when no fields to update", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await expect(
      runUpdateProject("u1", { projectId: "p1" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("updates name and status for Core member", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.project.update.mockResolvedValue({ id: "p1" });
    const out = await runUpdateProject("u1", { projectId: "p1", name: "New Name", status: "Active" });
    expect(out).toMatchObject({ ok: true, projectId: "p1" });
    expect(mockPrisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ name: "New Name", status: "Active" }) }),
    );
  });

  it("allows a non-Core project member to update", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.project.update.mockResolvedValue({ id: "p1" });
    const out = await runUpdateProject("u2", { projectId: "p1", description: "hello" });
    expect(out).toMatchObject({ ok: true });
  });

  it("normalises githubTeamSlug to lowercase-hyphenated", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.project.update.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u1", { projectId: "p1", githubTeamSlug: "My Cool Project!" });
    expect(mockPrisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ githubTeamSlug: "my-cool-project" }) }),
    );
  });

  it("treats empty githubTeamSlug as null", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.project.update.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u1", { projectId: "p1", githubTeamSlug: "" });
    expect(mockPrisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ githubTeamSlug: null }) }),
    );
  });

  it.each([
    { calendarEmail: "someone@dali.dartmouth.edu" },
    { repoUrls: ["https://github.com/dali-lab/dali-os"] },
    { githubTeamSlug: "owners" },
    { slackChannelName: "general" },
  ])("refuses a non-Core project member setting %j", async (patch) => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await expect(runUpdateProject("u1", { projectId: "p1", ...patch })).rejects.toMatchObject({
      name: "UpdateProjectError",
      status: 403,
    });
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
  });

  it("refuses a repo outside the lab's GitHub org, even from Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [] });
    await expect(
      runUpdateProject("u1", { projectId: "p1", repoUrls: ["https://github.com/someone-else/repo"] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
  });

  it("says which fields are Core only", () => {
    expect(UPDATE_PROJECT_TOOL.description).toContain("calendarEmail, repoUrls, githubTeamSlug and slackChannelName are Core only");
  });

  it("refuses a non-Core member setting isPrivate", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await expect(
      runUpdateProject("u2", { projectId: "p1", isPrivate: true }),
    ).rejects.toMatchObject({ name: "UpdateProjectError", status: 403 });
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
  });

  it("refuses a non-Core member changing status", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await expect(
      runUpdateProject("u2", { projectId: "p1", status: "Archived" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
  });

  it("lets Core set isPrivate", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u1", { projectId: "p1", isPrivate: true });
    expect(mockPrisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isPrivate: true } }),
    );
  });

  it("syncs the project group when the name changes", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    await runUpdateProject("u2", { projectId: "p1", name: " Atlas " });
    expect(ensureProjectGroup).toHaveBeenCalledWith("p1", "Atlas");
  });
});
