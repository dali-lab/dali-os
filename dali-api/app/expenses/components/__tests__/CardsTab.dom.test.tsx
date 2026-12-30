// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  submit: vi.fn(),
  confirm: vi.fn(),
  selects: [] as { ariaLabel?: string; onChange: (v: string) => void; options: { value: string; label: string }[] }[],
}));
vi.mock("../useExpenseActions", () => ({
  useExpenseActions: () => ({ submit: m.submit, busy: false, pendingIntent: null, error: null, result: null }),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: m.confirm, prompt: vi.fn(), choice: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }) }));
vi.mock("~/components/ui/floating", async (orig) => ({
  ...(await orig<typeof import("~/components/ui/floating")>()),
  Select: (props: (typeof m.selects)[number]) => {
    m.selects.push(props);
    return createElement("div", { "data-select": props.ariaLabel });
  },
}));

import { CardsTab, chargePill, type CardsTabData } from "../CardsTab";
import type { CardOption, ChargeRow, ExpenseRow, ViewerSummary } from "../types";
import { row } from "./fixtures";

vi.setSystemTime(new Date("2026-12-10T16:00:00Z"));

const patchParams = vi.fn();
let container: HTMLDivElement;
let root: Root;

const card: CardOption = { id: "k1", nickname: "Visa", last4: "1111", ownerId: "o", ownerName: "Grace Hopper", holderIds: [], holderGroupIds: [], defaultCategoryId: null, archived: false };
const viewer: ViewerSummary = { userId: "o", isCore: true, isStaff: false, ownedCardIds: ["k1"] };
const charge = (over: Partial<ChargeRow> = {}): ChargeRow => ({
  id: "ch1", postedAt: "2026-11-17", merchant: "GNOMON COPY", amountCents: 3687, state: "needs_receipt", canReview: false, expenseId: null, expenseMerchant: null, filedBy: null, ...over,
});
const data = (over: Partial<CardsTabData> = {}): CardsTabData => ({
  cards: [card], selectedCardId: "k1", chargeFilter: "all", charges: [], openCharges: [], candidates: [],
  holders: [{ id: "h1", name: "Ada Lovelace", photoUrl: "https://img.test/ada.png" }, { id: "h2", name: "Grace Hopper", photoUrl: null }], lastBatch: null, members: [], staff: [], groups: [], ...over,
});

function mount(tab: CardsTabData, categories: Parameters<typeof CardsTab>[0]["categories"] = []) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(CardsTab, { viewer, categories, tab, fileableCards: [], params: new URLSearchParams(), patchParams, onOpenExpense: vi.fn() }),
    ),
  );
}

beforeEach(() => {
  m.selects.length = 0;
});
afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = undefined as unknown as Root;
  vi.clearAllMocks();
});

const text = () => container.textContent ?? "";
const buttonIn = (scope: ParentNode, label: string) => [...scope.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === label);
const click = (el: HTMLElement | undefined) => act(() => el!.click());

describe("charge pills", () => {
  it("says who a waiting charge is waiting on", () => {
    expect(chargePill({ state: "waiting", canReview: true }).label).toBe("Waiting on you");
    expect(chargePill({ state: "waiting", canReview: false }).label).toBe("In review");
    expect(chargePill({ state: "matched", canReview: false }).label).toBe("Matched");
  });
});

describe("Cards tab charges", () => {
  it("lists a waiting charge with Open and no Unmatch", () => {
    mount(data({ charges: [charge({ state: "waiting", canReview: true, expenseId: "e1", filedBy: "Ada Lovelace" })] }));
    expect(text()).toContain("Waiting on you");
    expect(text()).toContain("filed by Ada Lovelace");
    expect(buttonIn(container, "Open")).toBeTruthy();
    expect(buttonIn(container, "Unmatch")).toBeUndefined();
  });

  it("asks one holder for a receipt from the popover", () => {
    mount(data({ charges: [charge()] }));
    click(buttonIn(container, "Ask for receipt"));
    const panel = document.body;
    expect(panel.textContent).toContain("Who had the card?");
    expect(panel.textContent).toContain("GNOMON COPY, $36.87 on Nov 17. They get a notification with a link to file it.");
    expect(panel.textContent).toContain("Not sure who, ask all 2 holders");
    expect(buttonIn(panel, "Send to Ada")).toBeUndefined();
    const radio = [...panel.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find((r) => r.closest("label")?.textContent === "Ada Lovelace")!;
    click(radio);
    click(buttonIn(panel, "Send to Ada"));
    expect(m.submit).toHaveBeenCalledWith("request-receipt", { chargeId: "ch1", userId: "h1" });
  });

  it("asks every holder when the last option is picked", () => {
    mount(data({ charges: [charge()] }));
    click(buttonIn(container, "Ask for receipt"));
    const all = [...document.body.querySelectorAll<HTMLInputElement>('input[type="radio"]')].at(-1)!;
    click(all);
    click(buttonIn(document.body, "Send to all"));
    expect(m.submit).toHaveBeenCalledWith("request-receipt", { chargeId: "ch1" });
  });

  it("says no holder matches in words only, so the popover stays small", () => {
    const holders = Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, name: `Holder ${i}`, photoUrl: null }));
    mount(data({ charges: [charge()], holders }));
    click(buttonIn(container, "Ask for receipt"));
    const search = document.body.querySelector<HTMLInputElement>('input[aria-label="Search card holders"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "zzz");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const none = document.body.querySelector("[data-no-results]")!;
    expect(none.textContent).toContain("No card holders match");
    expect(none.querySelector("[data-empty-state-art]")).toBeNull();
    click(buttonIn(document.body, "Clear filters"));
    expect(document.body.querySelector("[data-no-results]")).toBeNull();
  });

  it("keeps Send off until someone is chosen", () => {
    mount(data({ charges: [charge()] }));
    click(buttonIn(container, "Ask for receipt"));
    expect(buttonIn(document.body, "Send")?.disabled).toBe(true);
  });
});

describe("Cards tab with no charges", () => {
  it("says the card has none yet when nothing is filtered", () => {
    mount(data());
    expect(container.textContent).toContain("No charges on this card yet");
  });

  it("says nothing matches, and offers to clear, when a filter hides them all", () => {
    mount(data({ chargeFilter: "waiting" }));
    expect(container.textContent).toContain("No charges match");
    expect(container.textContent).not.toContain("No charges on this card yet");
    act(() => [...container.querySelectorAll("button")].filter((b) => /^Clear/.test(b.textContent!)).at(-1)!.click());
    expect(patchParams).toHaveBeenCalledWith({ charges: null });
  });
});

describe("Not on the statement yet", () => {
  const expense = (over: Partial<ExpenseRow> = {}) => row({ id: "e1", status: "APPROVED", paidWith: "STAFF_CARD", merchant: "Gnomon Copy", purpose: "Posters", submitterName: "Ada Lovelace", ...over });

  it("is hidden when every reviewed expense has its charge", () => {
    mount(data());
    expect(container.querySelector('[aria-label="Not on the statement yet"]')).toBeNull();
  });

  it("lists reviewed expenses with who filed them", () => {
    mount(data({ candidates: [expense()], openCharges: [charge()] }));
    const section = container.querySelector('[aria-label="Not on the statement yet"]')!;
    act(() => section.querySelector<HTMLElement>('[aria-label="More information"]')!.focus());
    expect(document.body.textContent).toContain("Reviewed expenses on this card with no matching charge. Most show up on the next statement.");
    expect(section.textContent).toContain("Gnomon Copy");
    expect(section.textContent).toContain("Posters · filed by Ada Lovelace");
    expect(section.textContent).toContain("Reviewed");
    expect(section.textContent).toContain("$36.87");
  });

  it("matches an expense to an open charge", () => {
    mount(data({ candidates: [expense()], openCharges: [charge()] }));
    const select = m.selects.find((s) => s.ariaLabel === "Match Gnomon Copy to a charge")!;
    expect(select.options.map((o) => o.value)).toEqual(["ch1"]);
    select.onChange("ch1");
    expect(m.submit).toHaveBeenCalledWith("match-charge", { expenseId: "e1", chargeId: "ch1" });
  });

  it("offers no charge to match when none are open", () => {
    mount(data({ candidates: [expense()] }));
    expect(m.selects.some((s) => s.ariaLabel?.startsWith("Match Gnomon Copy to a charge"))).toBe(false);
  });
});

describe("Undo upload", () => {
  it("confirms, then removes the latest upload", async () => {
    m.confirm.mockResolvedValue(true);
    mount(data({ lastBatch: { id: "b1", count: 3, importedAt: "2026-12-01T00:00:00.000Z" } }));
    expect(text()).toContain("Last upload on Nov 30 added 3 charges.");
    await act(async () => buttonIn(container, "Undo upload")!.click());
    expect(m.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Undo the last upload to Visa?",
        description: "Removes the 3 charges it added. Expenses they matched go back to Not on the statement yet.",
      }),
    );
    expect(m.submit).toHaveBeenCalledWith("undo-statement", { cardId: "k1", batchId: "b1" });
  });

  it("does nothing when the confirmation is cancelled", async () => {
    m.confirm.mockResolvedValue(false);
    mount(data({ lastBatch: { id: "b1", count: 1, importedAt: "2026-12-01T00:00:00.000Z" } }));
    await act(async () => buttonIn(container, "Undo upload")!.click());
    expect(m.submit).not.toHaveBeenCalled();
  });

  it("shows no Undo before anything was uploaded", () => {
    mount(data());
    expect(buttonIn(container, "Undo upload")).toBeUndefined();
  });
});

describe("archiving a category", () => {
  it("asks first, since it can't be brought back", async () => {
    mount(data(), [{ id: "cat1", label: "Travel", chartString: null, archived: false } as never]);
    const row = [...container.querySelectorAll("li")].find((li) => li.textContent?.includes("Travel"))!;
    const archive = () => act(async () => buttonIn(row, "Archive")!.click());
    m.confirm.mockResolvedValueOnce(false);
    await archive();
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Archive Travel?" }));
    expect(m.submit).not.toHaveBeenCalled();
    m.confirm.mockResolvedValueOnce(true);
    await archive();
    expect(m.submit).toHaveBeenCalledExactlyOnceWith("category-archive", { id: "cat1" });
  });
});
