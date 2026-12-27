import { describe, it, expect, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { emitPageMoved } from "../page-moved.server";

const tx = {} as any;
const from = { workspaceType: "Lab" as const, workspaceId: null, parentPageId: "a" };
const to = { workspaceType: "Project" as const, workspaceId: "p1", parentPageId: null };

describe("emitPageMoved", () => {
  it("emits document.moved with both placements and the carried counts", async () => {
    const request = new Request("http://x");
    await emitPageMoved(tx, { pageId: "pg", actorId: "u1", from, to, descendants: 2, files: 1, request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "document.moved",
      entityId: "pg",
      actor: { kind: "member", userId: "u1" },
      data: {
        fromWorkspaceType: "Lab",
        fromWorkspaceId: null,
        toWorkspaceType: "Project",
        toWorkspaceId: "p1",
        fromParentPageId: "a",
        toParentPageId: null,
        descendants: 2,
        files: 1,
      },
      request,
    });
  });

  it("defaults the counts to zero and uses the system actor without a user", async () => {
    vi.mocked(emit).mockClear();
    await emitPageMoved(tx, { pageId: "pg", actorId: null, from, to });
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ actor: { kind: "system" }, data: expect.objectContaining({ descendants: 0, files: 0 }) }));
  });
});
