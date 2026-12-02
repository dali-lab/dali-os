import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardKind: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { McpForbiddenError, McpInvalidError } from "../../errors";
import { refuseOutreachBoard } from "../outreach-guard";
import { runGetTask } from "../get-task";

const db = prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn> };
  project: { findUnique: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(canReadBoardKind).mockResolvedValue(true);
});

describe("refuseOutreachBoard", () => {
  it("refuses a task on the outreach board", async () => {
    db.task.findUnique.mockResolvedValue({ project: { kind: "AlumniOutreach" } });
    await expect(refuseOutreachBoard({ taskId: "t1" })).rejects.toBeInstanceOf(McpInvalidError);
  });

  it("refuses creating on the outreach board by project id", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "AlumniOutreach" });
    await expect(refuseOutreachBoard({ projectId: "a1" })).rejects.toBeInstanceOf(McpInvalidError);
  });

  it("lets standard and Core boards through", async () => {
    db.task.findUnique.mockResolvedValue({ project: { kind: "Standard" } });
    await expect(refuseOutreachBoard({ taskId: "t1" })).resolves.toBeUndefined();
    db.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    await expect(refuseOutreachBoard({ projectId: "p1" })).resolves.toBeUndefined();
  });

  it("does not look anything up with no ids, and passes an unknown task on to the tool", async () => {
    await expect(refuseOutreachBoard({})).resolves.toBeUndefined();
    db.task.findUnique.mockResolvedValue(null);
    await expect(refuseOutreachBoard({ taskId: "gone" })).resolves.toBeUndefined();
  });
});

describe("get_task on an outreach card", () => {
  const card = {
    id: "t1",
    title: "Ada Lovelace · Venue scout",
    project: { id: "a1", name: "Alumni outreach", kind: "AlumniOutreach" },
    _count: { comments: 0 },
    comments: [],
  };

  it("hides the card from a caller who cannot read the board", async () => {
    db.task.findUnique.mockResolvedValue(card);
    vi.mocked(canReadBoardKind).mockResolvedValue(false);
    await expect(runGetTask("u1", { taskId: "t1" })).rejects.toBeInstanceOf(McpForbiddenError);
  });

  it("refuses it even for Core, pointing at the alumni tools", async () => {
    db.task.findUnique.mockResolvedValue(card);
    await expect(runGetTask("u1", { taskId: "t1" })).rejects.toMatchObject({ status: 400 });
    expect(canReadBoardKind).toHaveBeenCalledWith("u1", "AlumniOutreach");
  });
});
