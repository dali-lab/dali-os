import { describe, expect, it } from "vitest";
import type { ExpenseViewer } from "../access";
import { memberRedirect, pickTab, reviewRedirect, surfaceTabs, tabHref } from "../surface";

const viewer = (over: Partial<ExpenseViewer> = {}): ExpenseViewer => ({ userId: "u", isCore: false, isStaff: false, ownedCardIds: [], ...over });
const member = viewer();
const core = viewer({ isCore: true });
const staff = viewer({ isCore: true, isStaff: true });
const coreCardOwner = viewer({ isCore: true, ownedCardIds: ["c1"] });
const q = (s: string) => new URLSearchParams(s);

describe("surfaceTabs", () => {
  it("gives everyone only their own expenses on the member page", () => {
    for (const v of [member, core, staff]) {
      expect(surfaceTabs(v, "member")).toEqual({ yours: true, approvals: false, all: false, cards: false });
    }
  });
  it("gives staff approvals, every expense and cards in review", () => {
    expect(surfaceTabs(staff, "review")).toEqual({ yours: false, approvals: true, all: true, cards: true });
  });
  it("gives Core who aren't staff every expense and cards, plus approvals for a card they own", () => {
    expect(surfaceTabs(core, "review")).toEqual({ yours: false, approvals: false, all: true, cards: true });
    expect(surfaceTabs(coreCardOwner, "review").approvals).toBe(true);
  });
  it("gives a member nothing in review", () => {
    expect(surfaceTabs(member, "review")).toEqual({ yours: false, approvals: false, all: false, cards: false });
  });
});

describe("pickTab", () => {
  it("opens the first tab the viewer has", () => {
    expect(pickTab(surfaceTabs(staff, "review"), null)).toBe("approvals");
    expect(pickTab(surfaceTabs(core, "review"), null)).toBe("all");
    expect(pickTab(surfaceTabs(member, "member"), null)).toBe("yours");
  });
  it("falls back to your expenses for an old or unknown tab on the member page", () => {
    expect(pickTab(surfaceTabs(member, "member"), "approvals")).toBe("yours");
    expect(pickTab(surfaceTabs(member, "member"), "nope")).toBe("yours");
  });
  it("refuses a review tab the viewer doesn't have", () => {
    expect(pickTab(surfaceTabs(core, "review"), "approvals")).toBeNull();
    expect(pickTab(surfaceTabs(staff, "review"), "nope")).toBe("approvals");
  });
});

describe("tabHref", () => {
  it("links the first tab to the bare page and the rest by tab", () => {
    expect(tabHref("member", "yours", surfaceTabs(member, "member"))).toBe("/expenses");
    expect(tabHref("review", "approvals", surfaceTabs(staff, "review"))).toBe("/core/expenses");
    expect(tabHref("review", "cards", surfaceTabs(staff, "review"))).toBe("/core/expenses?tab=cards");
    expect(tabHref("review", "all", surfaceTabs(core, "review"))).toBe("/core/expenses");
  });
});

describe("memberRedirect", () => {
  it("sends a Core viewer's old review tabs to Expense review, keeping the query", () => {
    expect(memberRedirect(core, q("tab=all&status=APPROVED"), null)).toBe("/core/expenses?tab=all&status=APPROVED");
    expect(memberRedirect(staff, q("tab=approvals"), null)).toBe("/core/expenses?tab=approvals");
  });
  it("sends someone else's expense to Expense review for anyone in Core", () => {
    expect(memberRedirect(staff, q("expense=e1"), { submitterId: "filer" })).toBe("/core/expenses?expense=e1");
  });
  it("keeps your own expense, a receipt request and plain members where they are", () => {
    expect(memberRedirect(staff, q("expense=e1"), { submitterId: "u" })).toBeNull();
    expect(memberRedirect(staff, q("charge=ch1"), null)).toBeNull();
    expect(memberRedirect(member, q("tab=approvals"), null)).toBeNull();
    expect(memberRedirect(member, q("expense=e1"), { submitterId: "filer" })).toBeNull();
  });
});

describe("reviewRedirect", () => {
  it("sends your own expense back to Expenses", () => {
    expect(reviewRedirect(staff, { id: "e1", submitterId: "u" })).toBe("/expenses?expense=e1");
  });
  it("stays for someone else's expense or none", () => {
    expect(reviewRedirect(staff, { id: "e1", submitterId: "filer" })).toBeNull();
    expect(reviewRedirect(staff, null)).toBeNull();
  });
});
