import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findTerm: vi.fn(),
  isLabMemberSession: vi.fn(),
  isCore: vi.fn(),
  canViewMentorship: vi.fn(),
  buildGrid: vi.fn(),
  loadTermForms: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: { term: { findUnique: mocks.findTerm } } }));
vi.mock("~/lib/auth", () => ({
  requireAuth: async () => ({ ok: true, user: { sub: "u1" } }),
  isLabMemberSession: mocks.isLabMemberSession,
}));
vi.mock("~/lib/roles", () => ({ isCore: mocks.isCore }));
vi.mock("~/lib/cors", () => ({ withCors: (_: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/lib/events/emit.server", () => ({ emit: vi.fn() }));
vi.mock("~/mentorship/lib/visibility", () => ({
  canViewMentorship: mocks.canViewMentorship,
  mentorshipPairWhere: async () => ({ pairs: "scope" }),
  mentorNoteWhere: async () => ({ notes: "scope" }),
}));
vi.mock("~/mentorship/lib/mentor-grid.server", () => ({ buildGrid: mocks.buildGrid }));
vi.mock("~/mentorship/lib/term-forms.server", () => ({ loadTermForms: mocks.loadTermForms }));

import { loader } from "../api.mentorship.pairs";

const term = { id: "t1", startDate: new Date(0), endDate: new Date(1) };
const grid = { weeks: [1], currentWeek: 1, termSelected: true, mentors: [{ mentor: { id: "m1" }, rows: [{ menteeId: "e1" }] }] };
const get = (query: string) =>
  loader({ request: new Request(`http://localhost/api/mentorship/pairs?view=grid${query}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findTerm.mockResolvedValue(term);
  mocks.isLabMemberSession.mockResolvedValue(true);
  mocks.canViewMentorship.mockResolvedValue(true);
  mocks.isCore.mockResolvedValue(false);
  mocks.buildGrid.mockResolvedValue(grid);
  mocks.loadTermForms.mockResolvedValue({ d1: {} });
});

describe("GET /api/mentorship/pairs?view=grid", () => {
  it("builds one project's grid inside the viewer's own scopes, without check-ins for a mentor", async () => {
    const res = await get("&projectId=p1&termId=t1");
    expect(await res.json()).toEqual({ grid, termForms: null });
    expect(mocks.buildGrid).toHaveBeenCalledWith({
      term,
      viewerId: "u1",
      pairScope: { pairs: "scope" },
      noteScope: { notes: "scope" },
      filters: { projectId: "p1" },
    });
    expect(mocks.loadTermForms).not.toHaveBeenCalled();
  });

  it("adds check-ins for Core, for the people in the grid", async () => {
    mocks.isCore.mockResolvedValue(true);
    const res = await get("&projectId=p1&termId=t1");
    expect((await res.json()).termForms).toEqual({ d1: {} });
    expect(mocks.loadTermForms).toHaveBeenCalledWith(term, ["m1", "e1"]);
  });

  it.each([
    ["someone outside mentorship", () => mocks.canViewMentorship.mockResolvedValue(false)],
    ["someone who isn't a lab member", () => mocks.isLabMemberSession.mockResolvedValue(false)],
  ])("refuses %s", async (_, arrange) => {
    arrange();
    expect((await get("&projectId=p1&termId=t1")).status).toBe(403);
    expect(mocks.buildGrid).not.toHaveBeenCalled();
  });

  it.each(["", "&projectId=p1", "&termId=t1"])("needs a project and a term (%s)", async (query) => {
    expect((await get(query)).status).toBe(400);
  });

  it("says when the term doesn't exist", async () => {
    mocks.findTerm.mockResolvedValue(null);
    expect((await get("&projectId=p1&termId=nope")).status).toBe(404);
  });
});
