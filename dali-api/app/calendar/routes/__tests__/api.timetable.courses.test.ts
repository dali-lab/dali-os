import { describe, it, expect, beforeEach, vi } from "vitest";

const prisma = vi.hoisted(() => ({ courseOffering: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isLabMember: vi.fn(async () => false) }));
vi.mock("~/lib/timetable-search.server", () => ({
  COURSE_HIT_SELECT: { crn: true },
  toCourseHit: (c: { crn: string }) => ({ crn: c.crn }),
}));

import { requireAuth } from "~/lib/auth";
import { loader } from "~/calendar/routes/api.timetable.courses";

const get = (qs: string) =>
  loader({ request: new Request(`http://localhost/api/timetable/courses?${qs}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "student", type: "dartmouth" } } as never);
  prisma.courseOffering.findMany.mockResolvedValue([{ crn: "123" }]);
});

describe("GET /api/timetable/courses", () => {
  it("lets a signed-in non-member search the timetable", async () => {
    const res = await get("termId=t1&q=cosc");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ courses: [{ crn: "123" }] });
    expect(prisma.courseOffering.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { termId: "t1", searchText: { contains: "cosc" } } }),
    );
  });

  it("turns away a signed-out request", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    const res = await get("termId=t1&q=cosc");
    expect(res.status).toBe(401);
    expect(prisma.courseOffering.findMany).not.toHaveBeenCalled();
  });

  it("returns nothing for a query under two characters", async () => {
    const res = await get("termId=t1&q=c");
    expect(await res.json()).toEqual({ courses: [] });
    expect(prisma.courseOffering.findMany).not.toHaveBeenCalled();
  });
});
