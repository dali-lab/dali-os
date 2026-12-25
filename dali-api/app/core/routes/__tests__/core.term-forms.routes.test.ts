import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: {
    staffingCycleFormBinding: { findFirst: vi.fn() },
    user: { findMany: vi.fn() },
    form: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })) }));
vi.mock("~/lib/roles", () => ({ canViewStaffing: vi.fn(), canManageStaffing: vi.fn(), isCore: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/projects/lib/term-forms-flag.server", () => ({ termFormsEnabled: vi.fn(), withQuery: vi.fn() }));
vi.mock("~/projects/lib/term-forms.server", () => ({
  loadTermFormsForTerm: vi.fn(),
  loadTermFormPage: vi.fn(),
  isRosterSlot: (s: string) => s !== "level-up",
}));
vi.mock("~/projects/lib/term-forms-needs-core.server", () => ({ loadTermFormsNeedsCore: vi.fn() }));
vi.mock("~/projects/lib/slot-board-page.server", () => ({ loadSlotBoard: vi.fn(), slotBoardAction: vi.fn() }));
vi.mock("~/projects/lib/level-up-board.server", () => ({ enrichLevelUpRows: vi.fn(), levelUpMemberIntent: vi.fn() }));
vi.mock("~/projects/lib/intent-validation", () => ({ resyncIntentSets: vi.fn() }));
vi.mock("~/projects/lib/form-slots", () => ({
  isSlot: (v: string) => ["intent-to-work", "project-bids", "level-up"].includes(v),
  listSelectableForms: vi.fn(async () => [{ id: "f1", name: "Winter intent form", published: true }]),
}));
vi.mock("~/projects/components/term-forms/TermFormPage", () => ({ TermFormPage: () => null }));
vi.mock("~/projects/components/term-forms/TermFormsOverview", () => ({ TermFormsOverview: () => null }));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { canManageStaffing, canViewStaffing, currentTerm } from "~/lib/roles";
import { termFormsEnabled } from "~/projects/lib/term-forms-flag.server";
import { loadTermFormPage, loadTermFormsForTerm } from "~/projects/lib/term-forms.server";
import { loadTermFormsNeedsCore } from "~/projects/lib/term-forms-needs-core.server";
import { loadSlotBoard, slotBoardAction } from "~/projects/lib/slot-board-page.server";
import { loader as overviewLoader } from "../core.term-forms";
import * as slotRoute from "../core.term-forms.$slot";

const row = (slot: string, over: Record<string, unknown> = {}) => ({
  slot,
  label: slot,
  term: { id: "t27w", code: "27W" },
  nextTermMissing: false,
  termStarted: false,
  state: "not-open",
  stillOpen: false,
  collecting: false,
  binding: null,
  counts: null,
  ...over,
});

const call = (loader: (a: never) => unknown, url: string, params: Record<string, string> = {}) =>
  loader({ request: new Request(url), params } as never) as Promise<Response & Record<string, unknown>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
  vi.mocked(canViewStaffing).mockResolvedValue(true);
  vi.mocked(canManageStaffing).mockResolvedValue(true);
  vi.mocked(termFormsEnabled).mockResolvedValue(true);
  h.prisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
  h.prisma.user.findMany.mockResolvedValue([]);
});

describe("overview loader", () => {
  const url = "http://os.test/core/term-forms";

  it("sends a signed-out visitor to login", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect((await call(overviewLoader, url)).headers.get("Location")).toBe("/login");
  });

  it("sends non-Core members home", async () => {
    vi.mocked(canViewStaffing).mockResolvedValue(false);
    const res = await call(overviewLoader, url);
    expect(res.headers.get("Location")).toBe("/");
    expect(loadTermFormsForTerm).not.toHaveBeenCalled();
  });

  it("sends Core back to the Core hub while the flag is off for them", async () => {
    vi.mocked(termFormsEnabled).mockResolvedValue(false);
    expect((await call(overviewLoader, url)).headers.get("Location")).toBe("/core");
  });

  it("returns the three rows in order with Needs Core", async () => {
    vi.mocked(loadTermFormsForTerm).mockResolvedValue({
      rows: [row("project-bids"), row("intent-to-work"), row("level-up")],
      terms: [{ id: "t27s", code: "27S" }, { id: "t27w", code: "27W" }],
      termId: "t27w",
    } as never);
    vi.mocked(loadTermFormsNeedsCore).mockResolvedValue({ count: 0, items: [] });
    vi.mocked(currentTerm).mockResolvedValue({ id: "t27w" } as never);
    const data = await call(overviewLoader, `${url}?term=t27w`);
    expect(loadTermFormsForTerm).toHaveBeenCalledWith("t27w");
    expect(data.terms).toEqual([{ id: "t27s", code: "27S", isCurrent: false }, { id: "t27w", code: "27W", isCurrent: true }]);
    expect((data.rows as { slot: string }[]).map((r) => r.slot)).toEqual(["intent-to-work", "level-up", "project-bids"]);
    expect(data.needsCore).toEqual({ count: 0, items: [] });
  });
});

describe("form page loader", () => {
  const load = (slot: string, search = "") =>
    call(slotRoute.loader as never, `http://os.test/core/term-forms/${slot}${search}`, { slot });

  it("404s an unknown slot", async () => {
    await expect(load("nope")).rejects.toMatchObject({ status: 404 });
  });

  it("sends non-Core members home and a viewer without the flag to the old page", async () => {
    vi.mocked(canViewStaffing).mockResolvedValue(false);
    expect((await load("level-up")).headers.get("Location")).toBe("/");
    vi.mocked(canViewStaffing).mockResolvedValue(true);
    vi.mocked(termFormsEnabled).mockResolvedValue(false);
    expect((await load("level-up")).headers.get("Location")).toBe("/core/level-up");
  });

  it("adds the row's term to the address when none is given", async () => {
    vi.mocked(loadTermFormPage).mockResolvedValue({ row: row("intent-to-work"), picker: { upcoming: null, collected: [] } } as never);
    expect((await load("intent-to-work")).headers.get("Location")).toBe("/core/term-forms/intent-to-work?term=t27w");
  });

  it("drops a term that doesn't exist", async () => {
    vi.mocked(loadTermFormPage).mockResolvedValue(null);
    expect((await load("intent-to-work", "?term=gone&q=ada")).headers.get("Location")).toBe("/core/term-forms/intent-to-work?q=ada");
  });

  it("returns the not-open state without loading a board", async () => {
    vi.mocked(loadTermFormPage).mockResolvedValue({ row: row("intent-to-work"), picker: { upcoming: null, collected: [] } } as never);
    h.prisma.staffingCycleFormBinding.findFirst.mockResolvedValue({
      staffingCycle: { term: { code: "26F" } },
      form: { name: "Fall intent form", updatedAt: new Date("2026-10-28T12:00:00Z"), versions: [{ questions: [{}, {}] }] },
    });
    const data = await load("intent-to-work", "?term=t27w");
    expect(loadSlotBoard).not.toHaveBeenCalled();
    expect(data.board).toBeNull();
    expect(data.reuse).toMatchObject({ termCode: "26F", formName: "Fall intent form", questionCount: 2 });
    expect(data.forms).toHaveLength(1);
  });

  it("loads the board and the missing people for a bound term", async () => {
    vi.mocked(loadTermFormPage).mockResolvedValue({
      row: row("intent-to-work", {
        state: "closed",
        binding: { formId: "f1", formName: "Winter intent form" },
        counts: { responded: 58, expected: 61, missing: 3, missingUserIds: ["u2", "u3"], levelUp: null },
      }),
      picker: { upcoming: null, collected: [] },
    } as never);
    vi.mocked(loadSlotBoard).mockResolvedValue({ gate: "ok" } as never);
    h.prisma.form.findUnique.mockResolvedValue({ lastRemindedAt: null });
    h.prisma.user.findMany.mockResolvedValue([
      { id: "u3", firstName: "Alan", lastName: "Kay", daliEmail: "alan@example.edu", dartmouthEmail: null },
      { id: "u2", firstName: "Ada", lastName: "Lovelace", daliEmail: null, dartmouthEmail: null },
    ]);
    const data = await load("intent-to-work", "?term=t27w");
    expect(loadSlotBoard).toHaveBeenCalledWith(expect.any(Request), "intent-to-work", { withTermColumns: true });
    expect(data.missing).toEqual([
      { userId: "u2", name: "Ada Lovelace", email: null },
      { userId: "u3", name: "Alan Kay", email: "alan@example.edu" },
    ]);
  });

  it("lists no missing people for level up", async () => {
    vi.mocked(loadTermFormPage).mockResolvedValue({
      row: row("level-up", {
        state: "open",
        binding: { formId: "f2", formName: "Level up" },
        counts: { responded: 12, expected: null, missing: null, missingUserIds: [], levelUp: { decided: 8, pending: 4, unmapped: 0 } },
      }),
      picker: { upcoming: null, collected: [] },
    } as never);
    vi.mocked(loadSlotBoard).mockResolvedValue({ gate: "ok" } as never);
    h.prisma.form.findUnique.mockResolvedValue(null);
    const data = await load("level-up", "?term=t27w");
    expect(data.missing).toEqual([]);
    expect(h.prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe("form page action", () => {
  it("hands the board's intents to the shared action as managers only", async () => {
    vi.mocked(slotBoardAction).mockResolvedValue(Response.json({ ok: true }));
    const request = new Request("http://os.test/core/term-forms/level-up?term=t1", { method: "POST" });
    await slotRoute.action({ request, params: { slot: "level-up" } } as never);
    expect(slotBoardAction).toHaveBeenCalledWith(request, "level-up", expect.objectContaining({ managersOnly: true, extraIntent: expect.any(Function) }));
  });

  it("only level up gets the promote intent", async () => {
    await slotRoute.action({ request: new Request("http://os.test/x", { method: "POST" }), params: { slot: "project-bids" } } as never);
    expect(vi.mocked(slotBoardAction).mock.calls[0][2]).toMatchObject({ extraIntent: undefined });
  });
});

describe("breadcrumbs", () => {
  it("reads Core / Term forms / the form", () => {
    expect(slotRoute.handle.breadcrumbTrail({ slot: "intent-to-work" })).toEqual([
      { label: "Core", to: "/core" },
      { label: "Term forms", to: "/core/term-forms" },
      { label: "Intent to work" },
    ]);
  });
});
