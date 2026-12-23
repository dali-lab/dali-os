import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ settings: vi.fn(), grid: vi.fn() }));

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("../_attention", () => ({ attentionSettingsFor: m.settings }));
vi.mock("../_board-sprints", () => ({
  loadBoardGrid: m.grid,
  gridSprints: () => [
    { number: 8, startsOn: Date.UTC(2026, 10, 23), endsOn: Date.UTC(2026, 10, 29) },
    { number: 9, startsOn: Date.UTC(2026, 10, 30), endsOn: Date.UTC(2026, 11, 6) },
  ],
}));

import { prisma } from "~/lib/db.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { runListEpics } from "~/mcp/tools/list-epics";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  epic: { findMany: ReturnType<typeof vi.fn> };
  task: { findMany: ReturnType<typeof vi.fn> };
};

const NOW = new Date("2026-11-25T15:00:00Z");
const epic = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: id,
  description: null,
  startsAt: new Date("2026-10-05T00:00:00Z"),
  endsAt: new Date("2026-11-08T00:00:00Z"),
  successMetric: null,
  archivedAt: null,
  owner: null,
  dependencies: [],
  stories: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  db.project.findUnique.mockResolvedValue({ kind: "Standard" });
  db.epic.findMany.mockResolvedValue([epic("late"), epic("fine", { endsAt: new Date("2026-12-20T00:00:00Z") })]);
  db.task.findMany.mockResolvedValue([
    { id: "t1", epicId: "late", storyId: null, startsAt: null, dueAt: null, status: "Todo", sprintStartsOn: new Date("2026-11-30T00:00:00Z") },
    { id: "t2", epicId: "fine", storyId: null, startsAt: null, dueAt: null, status: "Todo", sprintStartsOn: null },
  ]);
  vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() });
  m.settings.mockResolvedValue({ inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 });
  m.grid.mockResolvedValue({});
});

afterEach(() => vi.useRealTimers());

describe("list_epics attention", () => {
  it("flags an epic past its end with open tasks and leaves the others empty", async () => {
    const out = await runListEpics("u1", { projectId: "p1" });
    expect(out.epics.map((e) => (e as { attention?: string[] }).attention)).toEqual([["past-end"], []]);
  });

  it("flags a running epic with no tasks", async () => {
    db.epic.findMany.mockResolvedValue([epic("empty", { endsAt: null })]);
    db.task.findMany.mockResolvedValue([]);
    const out = await runListEpics("u1", { projectId: "p1" });
    expect((out.epics[0] as { attention?: string[] }).attention).toEqual(["no-tasks"]);
  });

  it("skips an epic whose status is Done", async () => {
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([["late", { computed: "Done", override: "Done", effective: "Done" }]]),
      stories: new Map(),
    } as never);
    const out = await runListEpics("u1", { projectId: "p1" });
    expect((out.epics[0] as { attention?: string[] }).attention).toEqual([]);
  });

  it("leaves the field out while the flag is off", async () => {
    m.settings.mockResolvedValue(null);
    const out = await runListEpics("u1", { projectId: "p1" });
    expect(out.epics[0]).not.toHaveProperty("attention");
    expect(m.grid).not.toHaveBeenCalled();
  });
});
