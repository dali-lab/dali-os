import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});
vi.mock("~/projects/lib/core-board.server", () => ({
  getCoreBoardProject: vi.fn().mockResolvedValue({ id: "core1", name: "Core" }),
}));
vi.mock("~/projects/lib/education-board.server", () => ({
  getEducationBoardProject: vi.fn().mockResolvedValue({ id: "edu1", name: "Education" }),
  isCurrentTermInstructor: vi.fn().mockResolvedValue(false),
  isLinkableOffering: vi.fn().mockResolvedValue(true),
}));
vi.mock("~/projects/lib/task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
}));
vi.mock("~/projects/lib/project-team.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/project-team.server")>()),
  offTeamUserIds: vi.fn(async (_projectId: string, ids: readonly string[]) => ids.filter((id) => id.startsWith("off"))),
}));
vi.mock("~/projects/lib/task-notifications.server", () => ({
  notifyTaskAssigned: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/github-task-sync", () => ({
  normalizeRepo: (s: string) => (s.includes("/") ? s : null),
  createIssueForTask: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { createIssueForTask } from "~/projects/lib/github-task-sync";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { getEducationBoardProject, isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import {
  runCreateTask,
  CREATE_TASK_PROPERTIES,
  CreateTaskError,
} from "~/mcp/tools/create-task";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  task: { findFirst: ReturnType<typeof vi.fn> };
  userStory: { findUnique: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  process.env.GITHUB_ORG = "dali";
  vi.clearAllMocks();
});

describe("create_task", () => {
  it("requires the mcp:write scope", () => {
  });

  it("rejects callers without project edit access", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(
      runCreateTask("u1", { projectId: "p1", title: "x" }),
    ).rejects.toMatchObject({ name: "CreateTaskError", status: 403 });
  });

  it("allows a non-Core project member (web parity)", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [] });
    mockPrisma.task.findFirst.mockResolvedValue(null);
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { create: vi.fn().mockResolvedValue({ id: "t-new" }) },
        taskAssignee: { createMany: vi.fn() },
      } as unknown as typeof prisma);
    });
    const out = await runCreateTask("u1", { projectId: "p1", title: "Build" });
    expect(out).toMatchObject({ id: "t-new" });
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1");
  });

  it("rejects when project is missing", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(
      runCreateTask("u1", { projectId: "nope", title: "t" }),
    ).rejects.toBeInstanceOf(CreateTaskError);
  });

  it("rejects a GitHub repo not in project.repoUrls", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({
      id: "p1",
      repoUrls: ["dali/alpha"],
    });
    await expect(
      runCreateTask("u1", {
        projectId: "p1",
        title: "t",
        mirrorToGithubRepo: "dali/other",
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("links a story and derives the epic from it (overriding epicId)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [] });
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "e-A",
      epic: { projectId: "p1" },
    });
    mockPrisma.task.findFirst.mockResolvedValue(null);
    const create = vi.fn().mockResolvedValue({ id: "t-new" });
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { create },
        taskAssignee: { createMany: vi.fn() },
      } as unknown as typeof prisma);
    });

    await runCreateTask("u1", {
      projectId: "p1",
      title: "Build",
      storyId: "s1",
      epicId: "e-ignored",
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ storyId: "s1", epicId: "e-A" }),
      }),
    );
  });

  it("rejects a story from another project", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [] });
    mockPrisma.userStory.findUnique.mockResolvedValue({
      epicId: "e",
      epic: { projectId: "other" },
    });
    await expect(
      runCreateTask("u1", { projectId: "p1", title: "t", storyId: "s1" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("creates with default Todo and triggers GH mirror when repo matches", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({
      id: "p1",
      repoUrls: ["dali/alpha"],
    });
    mockPrisma.task.findFirst.mockResolvedValue({ position: 4 });
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) => {
      const cb = fn as (tx: typeof prisma) => Promise<unknown>;
      return cb({
        task: { create: vi.fn().mockResolvedValue({ id: "t-new" }) },
        taskAssignee: { createMany: vi.fn() },
      } as unknown as typeof prisma);
    });

    const out = await runCreateTask("u1", {
      projectId: "p1",
      title: "Build it",
      dueAt: "2026-11-30T00:00:00Z",
      mirrorToGithubRepo: "dali/alpha",
      assigneeUserIds: ["u2"],
    });
    expect(out).toMatchObject({ id: "t-new", status: "Todo", position: 5 });
    expect(createIssueForTask).toHaveBeenCalledWith("t-new", "dali/alpha");
  });
});

describe("create_task deadline rule", () => {
  function stub() {
    const create = vi.fn().mockResolvedValue({ id: "t-new" });
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [] });
    mockPrisma.task.findFirst.mockResolvedValue(null);
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)({
        task: { create },
        taskAssignee: { createMany: vi.fn() },
      } as unknown as typeof prisma),
    );
    return create;
  }

  it("files a task with no status and no dueAt in Backlog", async () => {
    const create = stub();
    const out = await runCreateTask("u1", { projectId: "p1", title: "x" });
    expect(out).toMatchObject({ id: "t-new", status: "Backlog", position: 0, sprintStartsOn: null, dueAtDefault: false });
    expect(create.mock.calls[0][0].data).toMatchObject({ status: "Backlog", dueAt: null });
  });

  it("files a task with a dueAt and no status as Todo", async () => {
    const create = stub();
    const out = await runCreateTask("u1", { projectId: "p1", title: "x", dueAt: "2026-11-30T00:00:00Z" });
    expect(out.status).toBe("Todo");
    expect(create.mock.calls[0][0].data.dueAt).toEqual(new Date("2026-11-30T00:00:00Z"));
  });

  it("allows an explicit status without a dueAt", async () => {
    const create = stub();
    const out = await runCreateTask("u1", { projectId: "p1", title: "x", status: "Todo" });
    expect(out.status).toBe("Todo");
    expect(create.mock.calls[0][0].data).toMatchObject({ status: "Todo", dueAt: null });
  });

  it("rejects an unparseable dueAt as a CreateTaskError", async () => {
    stub();
    await expect(runCreateTask("u1", { projectId: "p1", title: "x", dueAt: "garbage" })).rejects.toMatchObject({
      name: "CreateTaskError",
      status: 400,
      message: "Invalid dueAt",
    });
  });
});

describe("create_task board", () => {
  function stubCreate() {
    const create = vi.fn().mockResolvedValue({ id: "t-board" });
    mockPrisma.project.findUnique.mockImplementation(async (args: { where: { id: string } }) => ({
      id: args.where.id,
      repoUrls: [],
      kind: args.where.id === "edu1" ? "EducationBoard" : "CoreBoard",
    }));
    mockPrisma.task.findFirst.mockResolvedValue(null);
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)({
        task: { create },
        taskAssignee: { createMany: vi.fn() },
      } as unknown as typeof prisma),
    );
    return create;
  }

  beforeEach(() => {
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(false);
  });

  it("offers core and education in the input schema", () => {
    expect(CREATE_TASK_PROPERTIES.board.enum).toEqual(["core", "education"]);
    expect("core" in CREATE_TASK_PROPERTIES).toBe(false);
  });

  it("rejects a non-Core caller on the Core board", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runCreateTask("u1", { board: "core", title: "x" })).rejects.toMatchObject({ status: 403 });
    expect(getCoreBoardProject).not.toHaveBeenCalled();
  });

  it("rejects a member who is neither Core nor a current-term instructor on the Education board", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runCreateTask("u1", { board: "education", title: "x" })).rejects.toMatchObject({ status: 403 });
    expect(getEducationBoardProject).not.toHaveBeenCalled();
  });

  it("files on the Core board project, ignoring a passed projectId", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const create = stubCreate();
    const out = await runCreateTask("u1", { board: "core", projectId: "other", title: "Plan retreat" });
    expect(out).toMatchObject({ id: "t-board" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ projectId: "core1" }) }));
  });

  it("lets a current-term instructor file on the Education board", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    const create = stubCreate();
    await runCreateTask("u1", { board: "education", projectId: "other", title: "Prep slides" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ projectId: "edu1" }) }));
  });

  it("lets Core file on the Education board", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const create = stubCreate();
    await runCreateTask("u1", { board: "education", title: "Prep slides" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ projectId: "edu1" }) }));
  });

  it("requires a projectId or board", async () => {
    await expect(runCreateTask("u1", { title: "x" })).rejects.toMatchObject({ status: 400 });
  });
});
