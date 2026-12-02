import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ task: { findUnique: vi.fn(), findMany: vi.fn() }, taskStatusChange: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
import { loadAlumHistory } from "../outreach-history.server";

beforeEach(() => {
  vi.clearAllMocks();
  db.task.findUnique.mockResolvedValue({ id: "t1", alumId: "a1", projectId: "p1", project: { kind: "AlumniOutreach" } });
  db.taskStatusChange.findMany.mockResolvedValue([{ fromStatus: "Todo", toStatus: "InProgress", changedAt: new Date("2026-12-01T00:00:00Z") }]);
  db.task.findMany.mockResolvedValue([
    { id: "t2", status: "Cancelled", archivedAt: new Date(), epic: { title: "Beta" }, story: { title: "Tester" } },
  ]);
});

describe("loadAlumHistory", () => {
  it("returns status changes and the alum's other cards, archived included", async () => {
    const out = await loadAlumHistory("t1");
    expect(out).toEqual({
      statusChanges: [{ from: "Todo", to: "InProgress", at: "2026-12-01T00:00:00.000Z" }],
      others: [{ id: "t2", initiative: "Beta", role: "Tester", status: "Cancelled", archived: true }],
    });
    const where = db.task.findMany.mock.calls[0]![0].where;
    expect(where).toEqual({ projectId: "p1", alumId: "a1", id: { not: "t1" } });
  });

  it("returns null for a card on another board", async () => {
    db.task.findUnique.mockResolvedValue({ id: "t1", alumId: null, projectId: "p", project: { kind: "Standard" } });
    expect(await loadAlumHistory("t1")).toBeNull();
  });
});
