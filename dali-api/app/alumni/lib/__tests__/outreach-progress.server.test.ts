import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  epic: { findMany: vi.fn() },
  task: { findMany: vi.fn(), groupBy: vi.fn() },
  communityEvent: { findMany: vi.fn() },
  scheduledMeeting: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/projects/lib/project-team.server", () => ({ resolveProjectTeam: vi.fn() }));
vi.mock("~/projects/lib/board-task-cards.server", () => ({ loadBoardTaskCards: vi.fn() }));
vi.mock("~/projects/lib/progress-board.server", () => ({ loadProgressBoardData: vi.fn() }));
vi.mock("~/projects/lib/kind-board.server", () => ({ getOrCreateKindBoard: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `signed:${v}` : null)) }));

import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { loadBoardTaskCards } from "~/projects/lib/board-task-cards.server";
import { loadProgressBoardData } from "~/projects/lib/progress-board.server";
import { getOrCreateKindBoard } from "~/projects/lib/kind-board.server";
import { loadOutreachProgress } from "../outreach-board.server";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getOrCreateKindBoard).mockResolvedValue({ id: "a1", name: "Alumni outreach" } as never);
  for (const m of [db.epic.findMany, db.task.findMany, db.task.groupBy, db.communityEvent.findMany, db.scheduledMeeting.findMany]) {
    m.mockResolvedValue([]);
  }
  vi.mocked(resolveProjectTeam).mockResolvedValue({ memberIds: new Set(["u2", "u1"]) } as never);
  vi.mocked(loadBoardTaskCards).mockResolvedValue([] as never);
  vi.mocked(loadProgressBoardData).mockResolvedValue({ taskFields: {} } as never);
});

describe("loadOutreachProgress", () => {
  it("gives each team member a resolved photo, sorted by name", async () => {
    db.user.findMany.mockResolvedValue([
      { id: "u2", firstName: "Grace", lastName: "Hopper", photoUrl: "uploads/grace.png" },
      { id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: null },
    ]);
    const out = await loadOutreachProgress({ userId: "u1", request: new Request("https://os.test/core/alumni") });
    expect(out!.members).toEqual([
      { id: "u1", name: "Ada Lovelace", photoUrl: null, domainId: null },
      { id: "u2", name: "Grace Hopper", photoUrl: "signed:uploads/grace.png", domainId: null },
    ]);
    expect(out!.options.owners).toEqual([
      { id: "u1", name: "Ada Lovelace", image: null },
      { id: "u2", name: "Grace Hopper", image: "signed:uploads/grace.png" },
    ]);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ photoUrl: true }) }));
  });
});
