import { describe, it, expect, beforeEach, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    staffingCycle: { findUnique: vi.fn() },
    staffingPreference: { findMany: vi.fn() },
    staffingAssignment: { findMany: vi.fn() },
    staffingBoardMember: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    user: { findMany: vi.fn(), findFirst: vi.fn() },
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ canManageStaffing: vi.fn() }));
vi.mock("../../lib/staffing-roster.server", () => ({
  addStaffingBoardMember: vi.fn(),
  removeStaffingBoardMember: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { loader, action } from "../api.staffing.board-member";
import { requireAuth } from "~/lib/auth";
import { canManageStaffing } from "~/lib/roles";
import { addStaffingBoardMember, removeStaffingBoardMember } from "../../lib/staffing-roster.server";

const ACTOR = "lead-1";

const search = (qs: string) =>
  loader({ request: new Request(`http://localhost/api/staffing/board-member?${qs}`) } as any);
const mutate = (method: string, body: unknown) =>
  action({
    request: new Request("http://localhost/api/staffing/board-member", {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  } as any);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: ACTOR } } as any);
  vi.mocked(canManageStaffing).mockResolvedValue(true);
  prismaMock.staffingCycle.findUnique.mockResolvedValue({ id: "c1" });
  prismaMock.staffingPreference.findMany.mockResolvedValue([]);
  prismaMock.staffingAssignment.findMany.mockResolvedValue([]);
  prismaMock.staffingBoardMember.findMany.mockResolvedValue([]);
  prismaMock.user.findMany.mockResolvedValue([]);
});

describe("auth", () => {
  it("returns 403 from loader and action for non-managers", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    expect((await search("cycleId=c1&q=ada")).status).toBe(403);
    expect((await mutate("POST", { cycleId: "c1", userId: "u" })).status).toBe(403);
    expect(addStaffingBoardMember).not.toHaveBeenCalled();
  });

  it("passes through an unauthenticated response", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as any);
    expect((await search("cycleId=c1&q=ada")).status).toBe(401);
    expect((await mutate("DELETE", {})).status).toBe(401);
  });
});

describe("GET search", () => {
  it("requires cycleId", async () => {
    expect((await search("q=ada")).status).toBe(400);
  });

  it("returns no results and runs no query for a query under 2 chars", async () => {
    const res = await search("cycleId=c1&q=%20a%20");
    expect(await res.json()).toEqual({ results: [] });
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it("excludes bidders, Proposed assignees and existing board members, and maps name/email", async () => {
    prismaMock.staffingPreference.findMany.mockResolvedValue([{ userId: "u-bid" }]);
    prismaMock.staffingAssignment.findMany.mockResolvedValue([{ userId: "u-prop" }]);
    prismaMock.staffingBoardMember.findMany.mockResolvedValue([{ userId: "u-board" }]);
    const mk = (id: string, first: string) => ({
      id,
      firstName: first,
      lastName: "Lovelace",
      daliEmail: `${first.toLowerCase()}@example.edu`,
      dartmouthEmail: null,
      photoUrl: `uploads/${id}`,
    });
    prismaMock.user.findMany.mockResolvedValue([mk("u-bid", "A"), mk("u-prop", "B"), mk("u-board", "C"), mk("u-ok", "Ada")]);
    const json = await (await search("cycleId=c1&q=lovelace")).json();
    expect(json.results).toHaveLength(1);
    expect(json.results[0]).toEqual({ userId: "u-ok", name: "Ada Lovelace", email: "ada@example.edu", photoUrl: "signed:uploads/u-ok" });
    expect(prismaMock.staffingAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { staffingCycleId: "c1", status: "Proposed" } }),
    );
  });

  it("restricts to DALI members, ANDs up to 4 tokens, and caps results at 10", async () => {
    prismaMock.user.findMany.mockResolvedValue(
      Array.from({ length: 15 }, (_, i) => ({
        id: `u${i}`,
        firstName: "Ada",
        lastName: "L",
        daliEmail: null,
        dartmouthEmail: null,
      })),
    );
    const json = await (await search("cycleId=c1&q=a%20b%20c%20d%20e%20f")).json();
    const where = prismaMock.user.findMany.mock.calls[0][0].where;
    expect(where.daliMember).toEqual({ isNot: null });
    expect(where.AND).toHaveLength(4);
    expect(json.results).toHaveLength(10);
  });
});

describe("POST / DELETE", () => {
  it("rejects other methods, bad JSON and bad bodies", async () => {
    expect((await mutate("PUT", { cycleId: "c1", userId: "u" })).status).toBe(405);
    expect((await mutate("POST", "{bad")).status).toBe(400);
    expect((await mutate("POST", { cycleId: "c1" })).status).toBe(400);
  });

  it("404s for an unknown cycle", async () => {
    prismaMock.staffingCycle.findUnique.mockResolvedValue(null);
    expect((await mutate("POST", { cycleId: "nope", userId: "u" })).status).toBe(404);
  });

  it("refuses to add a user who is not a DALI member", async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    const res = await mutate("POST", { cycleId: "c1", userId: "u-x" });
    expect(res.status).toBe(400);
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: { id: "u-x", daliMember: { isNot: null } },
      select: { id: true },
    });
    expect(addStaffingBoardMember).not.toHaveBeenCalled();
  });

  it("adds through the roster owner as the caller", async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: "u-ada" });
    const res = await mutate("POST", { cycleId: "c1", userId: "u-ada" });
    expect(await res.json()).toEqual({ ok: true });
    expect(addStaffingBoardMember).toHaveBeenCalledWith({
      cycleId: "c1",
      userId: "u-ada",
      actorId: ACTOR,
      request: expect.any(Request),
    });
  });

  it("DELETE removes through the roster owner without a member lookup", async () => {
    const res = await mutate("DELETE", { cycleId: "c1", userId: "u-ada" });
    expect(await res.json()).toEqual({ ok: true });
    expect(removeStaffingBoardMember).toHaveBeenCalledWith({
      cycleId: "c1",
      userId: "u-ada",
      actorId: ACTOR,
      request: expect.any(Request),
    });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });
});
