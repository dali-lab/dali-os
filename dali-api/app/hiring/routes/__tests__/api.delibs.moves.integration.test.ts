import { beforeEach, expect, it, vi } from "vitest";
import { prisma } from "~/lib/db.server";

vi.mock("~/lib/auth", async (orig) => ({
  ...(await orig<typeof import("~/lib/auth")>()),
  requireAuth: vi.fn(),
  requireCoreOrDomainLead: vi.fn(),
}));
vi.mock("~/hiring/lib/cycle-access.server", async (orig) => ({
  ...(await orig<typeof import("~/hiring/lib/cycle-access.server")>()),
  requireCycleAccess: vi.fn(async () => null),
}));
vi.mock("~/hiring/lib/confidentiality", async (orig) => ({
  ...(await orig<typeof import("~/hiring/lib/confidentiality")>()),
  requireApiSignedOrForbidden: vi.fn(async () => null),
}));

import { requireAuth, requireCoreOrDomainLead } from "~/lib/auth";
import { action } from "../api.delibs.$id.moves";

let sessionId: string;
const cards = ["a", "b", "c", "d"];

beforeEach(async () => {
  const user = await prisma.user.create({ data: { firstName: "Lee", lastName: "Lead" } });
  const auth = { ok: true, user: { sub: user.id, type: "user" } };
  vi.mocked(requireAuth).mockResolvedValue(auth as never);
  vi.mocked(requireCoreOrDomainLead).mockResolvedValue({ ok: true, auth } as never);
  const domain = await prisma.domain.create({ data: { code: "design", name: "Design", displayName: "Design" } });
  const cycle = await prisma.applicationCycle.create({ data: { name: "Fall" } });
  const session = await prisma.delibsSession.create({
    data: { applicationCycleId: cycle.id, domainId: domain.id, roundId: "first", openedById: user.id, columnOrder: { "No Decision": cards } },
  });
  sessionId = session.id;
});

it("saves every card when several are moved at once", async () => {
  const move = (cardId: string) =>
    action({
      request: new Request("http://localhost/moves", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cardId, toColumn: "Interview" }) }),
      params: { id: sessionId },
      context: {},
    } as never) as Promise<Response>;
  const answers = await Promise.all(cards.map(move));
  expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  const { columnOrder } = await prisma.delibsSession.findUniqueOrThrow({ where: { id: sessionId } });
  expect([...(columnOrder as Record<string, string[]>).Interview].sort()).toEqual(cards);
});
