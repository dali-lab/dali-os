import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("../_board-sprints", () => ({ loadBoardGrid: vi.fn(async () => null), gridSprints: vi.fn(() => []) }));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { LIST_EPICS_TOOL, runListEpics } from "~/mcp/tools/list-epics";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  epic: { findMany: ReturnType<typeof vi.fn> };
  task: { findMany: ReturnType<typeof vi.fn> };
};

const epicRow = {
  id: "e1",
  title: "Onboarding",
  description: null,
  startsAt: null,
  endsAt: null,
  successMetric: "Half of new members finish setup",
  archivedAt: new Date("2026-12-01T00:00:00.000Z"),
  owner: { id: "u2", firstName: "Ada", lastName: "Lovelace" },
  dependencies: [],
  stories: [
    {
      id: "s1",
      title: "Sign up",
      notes: null,
      checklist: null,
      startsAt: null,
      endsAt: null,
      dependencies: [],
      archivedAt: new Date("2026-12-02T00:00:00.000Z"),
      _count: { comments: 0 },
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findUnique.mockResolvedValue({ kind: "Standard" });
  db.epic.findMany.mockResolvedValue([]);
  db.task.findMany.mockResolvedValue([]);
  vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() });
});

describe("list_epics", () => {
  it("offers includeArchived as an optional boolean that defaults to false", () => {
    expect(LIST_EPICS_TOOL.inputSchema.properties.includeArchived).toEqual({ type: "boolean", default: false });
    expect(LIST_EPICS_TOOL.inputSchema.required).toEqual(["projectId"]);
  });

  it("leaves out archived epics and archived stories by default", async () => {
    await runListEpics("u1", { projectId: "p1" });
    const args = db.epic.findMany.mock.calls[0]![0];
    expect(args.where).toEqual({ projectId: "p1", archivedAt: null });
    expect(args.select.stories.where).toEqual({ archivedAt: null });
  });

  it("includes archived epics and stories when asked", async () => {
    await runListEpics("u1", { projectId: "p1", includeArchived: true });
    const args = db.epic.findMany.mock.calls[0]![0];
    expect(args.where).toEqual({ projectId: "p1" });
    expect(args.select.stories.where).toEqual({});
  });

  it("returns the owner, success metric and archive dates", async () => {
    db.epic.findMany.mockResolvedValue([epicRow]);
    const out = await runListEpics("u1", { projectId: "p1", includeArchived: true });
    expect(out.epics[0]).toMatchObject({
      owner: { id: "u2", name: "Ada Lovelace" },
      successMetric: "Half of new members finish setup",
      archivedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(out.epics[0].stories[0].archivedAt).toBe("2026-12-02T00:00:00.000Z");
  });

  it("returns null owner, metric and archive date for a live epic without them", async () => {
    db.epic.findMany.mockResolvedValue([
      { ...epicRow, owner: null, successMetric: null, archivedAt: null, stories: [] },
    ]);
    const out = await runListEpics("u1", { projectId: "p1" });
    expect(out.epics[0]).toMatchObject({ owner: null, successMetric: null, archivedAt: null });
  });
});
