import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ canReadBoardTask: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardTask: h.canReadBoardTask }));

import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const row = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1", type: "x", entityType: "Task", entityId: "t1", actorId: "u1", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n, ...over,
});
const request = new Request("http://x");

beforeEach(() => vi.clearAllMocks());

describe("owner-only", () => {
  it("shows an event only to its actor", async () => {
    expect(await VISIBILITY["owner-only"]!(row(), { userId: "u1" }, request)).toBe(true);
    expect(await VISIBILITY["owner-only"]!(row(), { userId: "u2" }, request)).toBe(false);
  });

  it("shows a system event to nobody", async () => {
    expect(await VISIBILITY["owner-only"]!(row({ actorId: null, actorKind: "system" }), { userId: "u1" }, request)).toBe(false);
  });
});

describe("task", () => {
  it("defers to the board read check for the task and the request", async () => {
    h.canReadBoardTask.mockResolvedValue(true);
    expect(await VISIBILITY.task!(row({ entityId: "t9" }), { userId: "u2" }, request)).toBe(true);
    expect(h.canReadBoardTask).toHaveBeenCalledWith("u2", "t9", request);
    h.canReadBoardTask.mockResolvedValue(false);
    expect(await VISIBILITY.task!(row(), { userId: "u2" }, request)).toBe(false);
  });
});
