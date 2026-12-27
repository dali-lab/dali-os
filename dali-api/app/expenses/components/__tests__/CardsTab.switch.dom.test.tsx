// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";

const m = vi.hoisted(() => ({
  submit: vi.fn(),
  confirm: vi.fn(async () => true),
  done: (() => {}) as (intent: string, result: unknown) => void,
  importFile: () => {},
}));
vi.mock("../useExpenseActions", () => ({
  useExpenseActions: (onDone: typeof m.done) => {
    m.done = onDone;
    return { submit: m.submit, busy: false, pendingIntent: null, error: null, result: null };
  },
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: m.confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("~/components/ui/floating", async (load) => ({ ...(await load<object>()), Select: () => null }));
vi.mock("../StatementUpload", async (load) => {
  const { StatementUpload } = await load<typeof import("../StatementUpload")>();
  return {
    StatementUpload: (props: Parameters<typeof StatementUpload>[0]) => {
      m.importFile = () => props.onImport({ cardId: props.cardId });
      return <StatementUpload {...props} />;
    },
  };
});

import { CardsTab, type CardsTabData } from "../CardsTab";

const card = (id: string, nickname: string) => ({ id, nickname, last4: "1234", ownerId: "u1", ownerName: "Ada", holderIds: [], holderGroupIds: [], defaultCategoryId: null, archived: false });
const imported = { ok: true, summary: { imported: 12, skipped: 0, skippedPending: 0, matched: 9, needsReceipt: 3, notOnStatement: 0, ambiguous: 0, errors: [], batchId: "batch-a" } };

const page = (selectedCardId: "a" | "b") => (
  <CardsTab
    viewer={{ userId: "u1", isCore: true, isStaff: true, ownedCardIds: [] }}
    categories={[]}
    fileableCards={[]}
    params={new URLSearchParams()}
    patchParams={() => {}}
    onOpenExpense={() => {}}
    tab={
      {
        cards: [card("a", "Programs Visa"), card("b", "Events Visa")], selectedCardId, chargeFilter: "all", charges: [], openCharges: [], candidates: [],
        holders: [], members: [], staff: [], groups: [],
        lastBatch: selectedCardId === "a" ? { id: "batch-a", count: 12, importedAt: "2026-12-20T15:00:00Z" } : { id: "batch-b", count: 40, importedAt: "2026-11-20T15:00:00Z" },
      } as CardsTabData
    }
  />
);
const status = () => document.querySelector('[role="status"]')!.textContent;

describe("a statement upload and the card it went to", () => {
  it("shows on its own card only, and Undo names the card it acts on", async () => {
    const view = renderDom(page("a"));
    act(() => m.importFile());
    act(() => void m.done("import-statement", imported));
    expect(status()).toContain("12 new charges");
    view.rerender(page("b"));
    expect(status()).toContain("added 40 charges");
    expect(status()).not.toContain("12 new charges");
    click(getButton(document, "Undo upload"));
    await act(async () => {});
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Undo the last upload to Events Visa?" }));
    expect(m.submit).toHaveBeenLastCalledWith("undo-statement", { cardId: "b", batchId: "batch-b" });
  });

  it("stays with its card when the answer comes after a switch", () => {
    const view = renderDom(page("a"));
    act(() => m.importFile());
    view.rerender(page("b"));
    act(() => void m.done("import-statement", imported));
    expect(status()).not.toContain("12 new charges");
    view.rerender(page("a"));
    expect(status()).toContain("12 new charges");
  });
});
