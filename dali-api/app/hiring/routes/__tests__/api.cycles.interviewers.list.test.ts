import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  cycleInterviewer: { findMany: vi.fn() },
  interviewConfig: { findUnique: vi.fn(async () => null) },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(async () => ({ ok: true, user: { sub: "u1" } })),
  requireCoreOrDomainLead: vi.fn(),
  forbidden: () => new Response(null, { status: 403 }),
}));
vi.mock("~/lib/roles", () => ({ hasCycleAccess: vi.fn() }));
vi.mock("~/hiring/lib/cycle-access.server", () => ({}));
vi.mock("~/hiring/lib/cycle-roster.server", () => ({}));
vi.mock("~/hiring/lib/interview-availability.server", () => ({}));

import { hasCycleAccess } from "~/lib/roles";
import { loader } from "../api.cycles.$cycleId.interviewers";

const get = () => loader({ request: new Request("http://localhost/x"), params: { cycleId: "c1" } } as never);

beforeEach(() => {
  vi.mocked(hasCycleAccess).mockResolvedValue(true);
  db.cycleInterviewer.findMany.mockResolvedValue([
    { id: "i1", userId: "u2", domainId: "d1", user: { firstName: "Ada", lastName: "Lovelace", daliEmail: null, photoUrl: "uploads/ada" } },
  ]);
});

describe("a round's interviewers", () => {
  it("come with a photo that can be shown", async () => {
    const [row] = await (await get()).json();
    expect(row).toMatchObject({ id: "i1", user: { firstName: "Ada", photoUrl: "signed:uploads/ada" } });
  });

  it("are refused without access to the cycle", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    expect((await get()).status).toBe(403);
  });
});
