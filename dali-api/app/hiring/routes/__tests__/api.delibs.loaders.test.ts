import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  requireCoreOrDomainLead: vi.fn(),
  hasLabMemberRecord: vi.fn(),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ hasCycleAccess: vi.fn() }));
vi.mock("~/hiring/lib/cycle-access.server", () => ({ canManageCycle: vi.fn(), requireCycleAccess: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", () => ({ requireApiSignedOrForbidden: vi.fn() }));
vi.mock("~/hiring/lib/delibs.server", () => ({ closeDelibsSession: vi.fn(), openDelibsSession: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { canManageCycle } from "~/hiring/lib/cycle-access.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { loader as sessionLoader } from "~/hiring/routes/api.delibs.$id";
import { loader as cycleLoader } from "~/hiring/routes/api.cycles.$cycleId.delibs";

const db = prisma as any;

const session = (over: Record<string, unknown> = {}) => ({
  id: "ds1",
  applicationCycleId: "c1",
  domainId: "dom1",
  status: "Active",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
  vi.mocked(hasCycleAccess).mockResolvedValue(true);
  vi.mocked(requireApiSignedOrForbidden).mockResolvedValue(null);
  vi.mocked(canManageCycle).mockResolvedValue(false);
  db.cycleReviewer.findFirst.mockResolvedValue(null);
});

describe("GET /api/hiring/delibs/:id", () => {
  const load = () =>
    sessionLoader({ request: new Request("http://test/api/hiring/delibs/ds1"), params: { id: "ds1" } } as any);

  it("403s a cycle member who neither manages the board nor reviews its domain", async () => {
    db.delibsSession.findUnique.mockResolvedValue(session());
    const res = await load();
    expect(res.status).toBe(403);
    expect(canManageCycle).toHaveBeenCalledWith("u1", "c1", "dom1");
    expect(db.cycleReviewer.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", applicationCycleId: "c1", domainId: "dom1" },
      select: { id: true },
    });
  });

  it("returns the board to a manager", async () => {
    db.delibsSession.findUnique.mockResolvedValue(session({ status: "Closed" }));
    vi.mocked(canManageCycle).mockResolvedValue(true);
    const res = await load();
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe("ds1");
  });

  it("returns a live board to a reviewer of its domain", async () => {
    db.delibsSession.findUnique.mockResolvedValue(session());
    db.cycleReviewer.findFirst.mockResolvedValue({ id: "cr1" });
    expect((await load()).status).toBe(200);
  });

  it("403s that reviewer once the board is closed", async () => {
    db.delibsSession.findUnique.mockResolvedValue(session({ status: "Closed" }));
    db.cycleReviewer.findFirst.mockResolvedValue({ id: "cr1" });
    expect((await load()).status).toBe(403);
  });

  it("still requires the confidentiality agreement", async () => {
    db.delibsSession.findUnique.mockResolvedValue(session());
    vi.mocked(canManageCycle).mockResolvedValue(true);
    vi.mocked(requireApiSignedOrForbidden).mockResolvedValue(new Response(null, { status: 403 }));
    expect((await load()).status).toBe(403);
  });
});

describe("GET /api/hiring/cycles/:cycleId/delibs", () => {
  const load = () =>
    cycleLoader({ request: new Request("http://test/api/hiring/cycles/c1/delibs"), params: { cycleId: "c1" } } as any);

  it("lists only the boards the caller may read", async () => {
    db.delibsSession.findMany.mockResolvedValue([
      session({ id: "managed", domainId: "lead-dom" }),
      session({ id: "reviewed", domainId: "rev-dom" }),
      session({ id: "reviewed-closed", domainId: "rev-dom", status: "Closed" }),
      session({ id: "other", domainId: "other-dom" }),
    ]);
    vi.mocked(canManageCycle).mockImplementation(async (_u, _c, domainId) => domainId === "lead-dom");
    db.cycleReviewer.findFirst.mockImplementation(async ({ where }: any) =>
      where.domainId === "rev-dom" ? { id: "cr1" } : null,
    );
    const res = await load();
    expect(res.status).toBe(200);
    expect((await res.json()).map((s: { id: string }) => s.id)).toEqual(["managed", "reviewed"]);
  });

  it("403s a caller without cycle access", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    expect((await load()).status).toBe(403);
    expect(db.delibsSession.findMany).not.toHaveBeenCalled();
  });
});
