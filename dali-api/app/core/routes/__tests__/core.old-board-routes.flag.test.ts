import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ canViewStaffing: vi.fn(), canManageStaffing: vi.fn() }));
vi.mock("~/projects/lib/term-forms-flag.server", () => ({
  termFormsEnabled: vi.fn(),
  withQuery: (path: string, request: Request) => {
    const qs = new URL(request.url).searchParams.toString();
    return qs ? `${path}?${qs}` : path;
  },
}));
vi.mock("~/projects/lib/slot-board-page.server", () => ({ loadSlotBoard: vi.fn(), slotBoardAction: vi.fn() }));
vi.mock("~/projects/lib/level-up-board.server", () => ({ enrichLevelUpRows: vi.fn(), levelUpMemberIntent: vi.fn() }));
vi.mock("~/projects/lib/intent-validation", () => ({ resyncIntentSets: vi.fn() }));
vi.mock("~/projects/components/StaffingBoardPage", () => ({ StaffingBoardPage: () => null }));
vi.mock("~/projects/components/LevelUpActions", () => ({ useLevelUpTable: () => ({}) }));

import { requireAuth } from "~/lib/auth";
import { termFormsEnabled } from "~/projects/lib/term-forms-flag.server";
import { loadSlotBoard } from "~/projects/lib/slot-board-page.server";
import * as intent from "../core.intent-to-work";
import * as bids from "../core.project-bids";
import * as levelUp from "../core.level-up";

const ROUTES = [
  { slot: "intent-to-work", route: intent },
  { slot: "project-bids", route: bids },
  { slot: "level-up", route: levelUp },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(loadSlotBoard).mockResolvedValue({ gate: "ok" } as never);
});

describe.each(ROUTES)("/core/$slot", ({ slot, route }) => {
  const load = (search: string) =>
    route.loader({ request: new Request(`http://os.test/core/${slot}${search}`) } as never) as Promise<Response>;

  it("moves to Term forms with the flag on, keeping the query", async () => {
    vi.mocked(termFormsEnabled).mockResolvedValue(true);
    const res = await load("?term=t1&q=ada");
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`/core/term-forms/${slot}?term=t1&q=ada`);
    expect(loadSlotBoard).not.toHaveBeenCalled();
  });

  it("moves to Term forms without a query too", async () => {
    vi.mocked(termFormsEnabled).mockResolvedValue(true);
    expect((await load("")).headers.get("Location")).toBe(`/core/term-forms/${slot}`);
  });

  it("renders the board as before with the flag off", async () => {
    vi.mocked(termFormsEnabled).mockResolvedValue(false);
    expect(await load("?term=t1")).toEqual({ gate: "ok" });
    expect(vi.mocked(loadSlotBoard).mock.calls[0][1]).toBe(slot);
  });

  it("leaves a signed-out visitor to the board's own login redirect", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    await load("");
    expect(loadSlotBoard).toHaveBeenCalled();
  });
});
