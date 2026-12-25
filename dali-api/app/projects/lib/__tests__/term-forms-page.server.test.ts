import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  access: vi.fn(),
  page: vi.fn(),
  forms: vi.fn(),
  bidIntent: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: { form: { findUnique: vi.fn().mockResolvedValue(null) } } }));
vi.mock("../form-slots", () => ({ isSlot: () => true, listSelectableForms: m.forms }));
vi.mock("../slot-board-page.server", () => ({ loadSlotBoard: vi.fn().mockResolvedValue({ gate: "ok" }) }));
vi.mock("../level-up-board.server", () => ({ enrichLevelUpRows: vi.fn() }));
vi.mock("../term-forms.server", () => ({ loadTermFormPage: m.page, loadTermFormsOverview: vi.fn(), isRosterSlot: () => true }));
vi.mock("../term-forms-needs-core.server", () => ({ loadTermFormsNeedsCore: vi.fn() }));
vi.mock("../term-forms-ui.server", () => ({
  requireTermFormsAccess: m.access,
  loadBidIntentView: m.bidIntent,
  loadMissingPeople: vi.fn(),
  loadReuseSource: vi.fn(),
}));

import { loadTermFormBoardPage } from "../term-forms-page.server";

const forms = [
  { id: "f1", name: "Bound form", published: true },
  { id: "f2", name: "Another form", published: true },
];
const load = async (slot: string) => {
  const res = await loadTermFormBoardPage(new Request(`http://x/core/term-forms/${slot}?term=t1`), slot);
  if (res instanceof Response) throw res;
  return res;
};

beforeEach(() => {
  m.access.mockResolvedValue({ userId: "u1", canManage: true });
  m.forms.mockReset().mockResolvedValue(forms);
  m.bidIntent.mockResolvedValue({ view: {}, intents: new Map() });
  m.page.mockResolvedValue({
    row: { term: { id: "t1", code: "27W" }, binding: { formId: "f1", cycleId: "c1", otherBidFormIds: [] }, counts: null },
    picker: {},
  });
});

describe("the forms Settings can pick from", () => {
  it("includes the bound form and the others", async () => {
    expect((await load("intent-to-work")).forms).toEqual(forms);
  });

  it("offers project bids only the unbound ones as extra bid forms", async () => {
    const page = await load("project-bids");
    expect(page.forms).toEqual(forms);
    expect(page.bids?.formOptions.map((f) => f.id)).toEqual(["f2"]);
  });

  it("is empty for someone who can't manage the form", async () => {
    m.access.mockResolvedValue({ userId: "u1", canManage: false });
    expect((await load("intent-to-work")).forms).toEqual([]);
    expect(m.forms).not.toHaveBeenCalled();
  });
});
