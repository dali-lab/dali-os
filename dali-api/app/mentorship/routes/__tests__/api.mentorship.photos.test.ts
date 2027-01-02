import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  projectAssignment: { findMany: vi.fn() },
  staffingMentorRole: { findMany: vi.fn() },
  externalMentor: { findMany: vi.fn() },
  domain: { findMany: vi.fn() },
  mentorshipPair: { findMany: vi.fn() },
  project: { findMany: vi.fn() },
  term: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("../../lib/pairs.server", () => ({}));
vi.mock("../../lib/mentor-grid.server", () => ({}));
vi.mock("../../lib/term-forms.server", () => ({}));
vi.mock("../../lib/visibility", () => ({
  canViewMentorship: vi.fn(async () => true),
  mentorNoteWhere: vi.fn(),
  mentorshipPairWhere: vi.fn(async () => ({})),
}));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { loader as rosterLoader } from "../api.mentorship.roster";
import { loader as pairsLoader } from "../api.mentorship.pairs";

const get = (loader: (args: never) => Promise<Response>, query: string) =>
  loader({ request: new Request(`http://localhost/api/mentorship?${query}`) } as never);

beforeEach(() => {
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  for (const table of Object.values(db)) table.findMany.mockReset().mockResolvedValue([]);
});

describe("people in the pairing editor", () => {
  it("gives the roster's members and external mentors their photos", async () => {
    db.projectAssignment.findMany.mockResolvedValue([
      { userId: "a", domainId: "d", level: "P1", user: { firstName: "Ada", lastName: "Abel", photoUrl: "uploads/a" } },
      { userId: "b", domainId: "d", level: "P3", user: { firstName: "Bo", lastName: "Baker", photoUrl: null } },
    ]);
    db.externalMentor.findMany.mockResolvedValue([
      { userId: "c", domainId: "d", user: { firstName: "Cy", lastName: "Cole", photoUrl: "uploads/c" } },
    ]);
    const { members } = await (await get(rosterLoader as never, "projectId=p&termId=t&cycleId=x")).json();
    expect(members.map((m: { id: string; photoUrl: string | null; external: boolean }) => [m.id, m.photoUrl, m.external])).toEqual([
      ["a", "signed:uploads/a", false],
      ["b", null, false],
      ["c", "signed:uploads/c", true],
    ]);
  });

  it("keeps the roster to Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await get(rosterLoader as never, "projectId=p&termId=t")).status).toBe(403);
  });

  it("gives a pair's mentor a photo, for one who is off the roster", async () => {
    db.mentorshipPair.findMany.mockResolvedValue([
      {
        id: "pair", projectId: "p", termId: "t", domainId: "d", manual: false,
        mentor: { id: "m", firstName: "Mae", lastName: "Moss", photoUrl: "uploads/m" },
        mentee: { id: "a", firstName: "Ada", lastName: "Abel" },
      },
    ]);
    const { pairs } = await (await get(pairsLoader as never, "projectId=p")).json();
    expect(pairs[0].mentor).toEqual({ id: "m", firstName: "Mae", lastName: "Moss", photoUrl: "signed:uploads/m" });
  });
});
