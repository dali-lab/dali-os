import { describe, expect, it } from "vitest";
import type { ExpenseViewer } from "../../lib/access";
import { OWN, buildPatch, cardChoice, formBlockers, initialForm, permissionsFor, showsAttendees } from "../card-form";
import { cardSaveFields, categorySaveFields, initialCardForm } from "../CardForms";
import { noReceiptFields, noReceiptMissing } from "../NoReceiptForm";
import { importFields, importSummaryLine, mappingReady, matchSummaryLine } from "../StatementUpload";
import { view } from "./fixtures";

const viewer = (over: Partial<ExpenseViewer> = {}): ExpenseViewer => ({ userId: "filer", isCore: false, isStaff: false, ownedCardIds: [], ...over });

describe("initialForm and buildPatch", () => {
  it("starts from the expense and sends nothing when untouched", () => {
    const e = view();
    expect(initialForm(e)).toMatchObject({ merchant: "Gnomon Copy", date: "2026-11-17", amount: "36.87", paidWith: OWN, categoryId: "c1" });
    expect(buildPatch(initialForm(e), e, "edit")).toEqual({});
  });
  it("sends only what changed", () => {
    const e = view();
    const f = { ...initialForm(e), merchant: "Copy Shop", amount: "40", date: "" };
    expect(buildPatch(f, e, "edit")).toEqual({ merchant: "Copy Shop", amount: "40", purchasedAt: null });
  });
  it("maps the paid-with choice to a card or personal", () => {
    const e = view();
    expect(buildPatch({ ...initialForm(e), paidWith: cardChoice("k1") }, e, "edit")).toEqual({ paidWith: "STAFF_CARD", cardId: "k1" });
    const staff = view({ paidWith: "STAFF_CARD", cardId: "k1" });
    expect(buildPatch({ ...initialForm(staff), paidWith: OWN }, staff, "edit")).toEqual({ paidWith: "OWN_CARD", cardId: null });
  });
  it("lets an approver change only category and purpose", () => {
    const e = view({ status: "SUBMITTED" });
    const f = { ...initialForm(e), merchant: "Other", categoryId: "c2", purpose: "New" };
    expect(buildPatch(f, e, "coding")).toEqual({ categoryId: "c2", purpose: "New" });
  });
  it("sends the no-receipt reason only on a no-receipt expense", () => {
    const e = view({ noReceipt: true, noReceiptReason: "Lost" });
    expect(buildPatch({ ...initialForm(e), reason: "Lost it" }, e, "edit")).toEqual({ noReceiptReason: "Lost it" });
    const normal = view();
    expect(buildPatch({ ...initialForm(normal), reason: "x" }, normal, "edit")).toEqual({});
  });
});

describe("formBlockers", () => {
  it("is empty for a complete expense", () => {
    expect(formBlockers(initialForm(view()), view())).toEqual([]);
  });
  it("lists what is missing", () => {
    const e = view({ merchant: null, totalCents: null, categoryId: null, purchasedAt: null, paidWith: null });
    expect(formBlockers(initialForm(e), e)).toEqual(
      expect.arrayContaining(["Choose how it was paid.", "Add the merchant.", "Add the purchase date.", "Add the amount.", "Pick a category."]),
    );
  });
  it("asks for the reason on a no-receipt expense", () => {
    const e = view({ noReceipt: true });
    expect(formBlockers(initialForm(e), e)).toContain("Say why there is no receipt.");
  });
  it("follows the form, not the saved expense", () => {
    const e = view();
    expect(formBlockers({ ...initialForm(e), amount: "0" }, e)).toContain("Add the amount.");
  });
});

describe("permissionsFor", () => {
  it("lets the filer edit, submit, and delete a draft", () => {
    expect(permissionsFor(view(), viewer())).toMatchObject({ canEdit: true, canDelete: true, canDecide: false, canWithdraw: false });
  });
  it("lets the filer edit and delete a returned expense", () => {
    expect(permissionsFor(view({ status: "RETURNED" }), viewer())).toMatchObject({ canEdit: true, canDelete: true });
  });
  it("keeps delete away from submitted, approved and paid expenses", () => {
    for (const status of ["SUBMITTED", "APPROVED", "PAID"] as const) {
      expect(permissionsFor(view({ status }), viewer()).canDelete).toBe(false);
    }
  });
  it("lets the filer withdraw but not approve a submitted expense", () => {
    expect(permissionsFor(view({ status: "SUBMITTED" }), viewer())).toMatchObject({ canWithdraw: true, canDecide: false, canEdit: false });
  });
  it("lets staff decide a submitted expense", () => {
    expect(permissionsFor(view({ status: "SUBMITTED" }), viewer({ userId: "s", isStaff: true }))).toMatchObject({ canDecide: true, canEdit: false });
  });
  it("lets a card owner decide only on their own card", () => {
    const e = view({ status: "SUBMITTED", paidWith: "STAFF_CARD", cardId: "k1" });
    expect(permissionsFor(e, viewer({ userId: "o", ownedCardIds: ["k1"] })).canDecide).toBe(true);
    expect(permissionsFor(e, viewer({ userId: "o", ownedCardIds: ["k2"] })).canDecide).toBe(false);
    expect(permissionsFor({ ...e, cardArchived: true }, viewer({ userId: "o", ownedCardIds: ["k1"] })).canDecide).toBe(false);
  });
  it("offers paid only for approved personal-card expenses", () => {
    const approved = view({ status: "APPROVED" });
    expect(permissionsFor(approved, viewer()).canMarkPaid).toBe(true);
    expect(permissionsFor(approved, viewer({ userId: "s", isStaff: true })).canMarkPaid).toBe(true);
    expect(permissionsFor(approved, viewer({ userId: "x" })).canMarkPaid).toBe(false);
    expect(permissionsFor({ ...approved, paidWith: "STAFF_CARD", cardId: "k" }, viewer()).canMarkPaid).toBe(false);
    expect(permissionsFor(view({ status: "PAID" }), viewer()).canMarkPaid).toBe(false);
  });
  it("offers unmatch to the card owner or Core on a matched staff-card expense", () => {
    const e = view({ status: "APPROVED", paidWith: "STAFF_CARD", cardId: "k1", matched: true });
    expect(permissionsFor(e, viewer({ userId: "o", ownedCardIds: ["k1"] })).canUnmatch).toBe(true);
    expect(permissionsFor(e, viewer({ userId: "c", isCore: true })).canUnmatch).toBe(true);
    expect(permissionsFor(e, viewer({ userId: "x" })).canUnmatch).toBe(false);
  });
});

describe("no-receipt form helpers", () => {
  const f = { merchant: " Co-op ", date: "2026-11-17", amount: "12.50", purpose: " Snacks ", categoryId: "c1", paidWith: OWN, reason: " Lost " };
  it("requires a reason, merchant, date, amount and payment", () => {
    expect(noReceiptMissing(f, false)).toBeNull();
    expect(noReceiptMissing({ ...f, reason: " " }, false)).toBe("Say why there is no receipt.");
    expect(noReceiptMissing({ ...f, merchant: "" }, false)).toBe("Add the merchant.");
    expect(noReceiptMissing({ ...f, date: "" }, false)).toBe("Add the purchase date.");
    expect(noReceiptMissing({ ...f, amount: "abc" }, false)).toBe("Add the amount.");
    expect(noReceiptMissing({ ...f, paidWith: "" }, false)).toBe("Choose how it was paid.");
    expect(noReceiptMissing({ ...f, paidWith: "" }, true)).toBeNull();
  });
  it("posts trimmed fields and the payment choice", () => {
    expect(noReceiptFields(f)).toMatchObject({ merchant: "Co-op", reason: "Lost", purpose: "Snacks", paidWith: "OWN_CARD" });
    expect(noReceiptFields({ ...f, paidWith: cardChoice("k1") })).toMatchObject({ paidWith: "STAFF_CARD", cardId: "k1" });
  });
  it("answers a charge instead of choosing a payment", () => {
    const out = noReceiptFields(f, "ch1");
    expect(out.chargeId).toBe("ch1");
    expect(out.paidWith).toBeUndefined();
  });
});

describe("card and statement helpers", () => {
  it("serializes card and category saves", () => {
    expect(cardSaveFields("k1", { nickname: " P ", last4: "1234", ownerId: "o", holderIds: ["a"], holderGroupIds: ["g1"], defaultCategoryId: "" })).toEqual({
      id: "k1", nickname: "P", last4: "1234", ownerId: "o", holderIds: '["a"]', holderGroupIds: '["g1"]', defaultCategoryId: "",
    });
    expect(cardSaveFields(null, { nickname: "P", last4: "1", ownerId: "o", holderIds: [], holderGroupIds: [], defaultCategoryId: "" }).id).toBeUndefined();
    expect(categorySaveFields(null, { label: " T ", chartString: " X ", hints: "a, b" })).toEqual({ label: "T", chartString: "X", hints: "a, b" });
  });
  it("starts a card's holders from the people and groups that can still be picked", () => {
    const card = {
      id: "k1", nickname: "Visa", last4: "1234", ownerId: "o", ownerName: "Grace Hopper",
      holderIds: ["ada", "alum"], holderGroupIds: ["g1", "archived"], defaultCategoryId: null, archived: false,
    };
    const form = initialCardForm(card, [{ id: "ada", name: "Ada Lovelace", photoUrl: null }], [{ id: "g1", name: "Designers", memberCount: 3 }]);
    expect(form).toEqual({ nickname: "Visa", last4: "1234", ownerId: "o", holderIds: ["ada"], holderGroupIds: ["g1"], defaultCategoryId: "" });
    expect(initialCardForm(null, [], [])).toEqual({ nickname: "", last4: "", ownerId: "", holderIds: [], holderGroupIds: [], defaultCategoryId: "" });
  });
  it("needs three different columns from the header", () => {
    const headers = ["Date", "Description", "Amount"];
    expect(mappingReady(headers, { date: "Date", merchant: "Description", amount: "Amount", invertSign: false })).toBe(true);
    expect(mappingReady(headers, { date: "Date", merchant: "Date", amount: "Amount", invertSign: false })).toBe(false);
    expect(mappingReady(headers, { date: "", merchant: "Description", amount: "Amount", invertSign: false })).toBe(false);
    expect(mappingReady(headers, { date: "Nope", merchant: "Description", amount: "Amount", invertSign: false })).toBe(false);
  });
  it("needs a status column from the header only when one is chosen", () => {
    const headers = ["Date", "Description", "Amount", "Status"];
    const base = { date: "Date", merchant: "Description", amount: "Amount", invertSign: false };
    expect(mappingReady(headers, { ...base, status: "Status" })).toBe(true);
    expect(mappingReady(headers, { ...base, status: "" })).toBe(true);
    expect(mappingReady(headers, { ...base, status: "Nope" })).toBe(false);
    expect(mappingReady(headers, { ...base, status: "Amount" })).toBe(false);
  });
  it("posts the status column only when one is chosen", () => {
    const m = { date: "D", merchant: "M", amount: "A", invertSign: false };
    expect(importFields("k1", "csv", { ...m, status: "S" }).status).toBe("S");
    expect(importFields("k1", "csv", { ...m, status: "" })).not.toHaveProperty("status");
  });
  it("posts the mapping and the sign toggle", () => {
    const m = { date: "D", merchant: "M", amount: "A", invertSign: true };
    expect(importFields("k1", "csv", m)).toEqual({ cardId: "k1", csv: "csv", date: "D", merchant: "M", amount: "A", invertSign: "1" });
    expect(importFields("k1", "csv", { ...m, invertSign: false }).invertSign).toBeUndefined();
  });
});

describe("import summary", () => {
  const base = { imported: 0, skipped: 0, skippedPending: 0, batchId: null, matched: 0, needsReceipt: 0, notOnStatement: 0, ambiguous: 0, errors: [] };
  it("says what was new, already here and pending", () => {
    expect(importSummaryLine({ ...base, imported: 12, skipped: 30, skippedPending: 3 })).toBe(
      "12 new charges. 30 were already here from the last upload. 3 pending charges left out until they post.",
    );
  });
  it("leaves out the parts that are zero and uses singular forms", () => {
    expect(importSummaryLine({ ...base, imported: 1 })).toBe("1 new charge.");
    expect(importSummaryLine({ ...base, imported: 2, skipped: 1, skippedPending: 1 })).toBe(
      "2 new charges. 1 was already here from the last upload. 1 pending charge left out until it posts.",
    );
    expect(importSummaryLine(base)).toBe("No new charges.");
  });
  it("summarizes matching and unreadable rows", () => {
    expect(matchSummaryLine({ ...base, matched: 2, needsReceipt: 3, ambiguous: 1, errors: [{ line: 2, message: "x" }] })).toBe(
      "2 matched, 3 need a receipt, 1 need you to pick. 1 row couldn't be read.",
    );
  });
});

describe("attendees and project in the form", () => {
  it("starts from what the expense has", () => {
    const form = initialForm(view({ attendeeIds: ["a"], projectId: "p1" }));
    expect(form).toMatchObject({ attendeeIds: ["a"], projectId: "p1" });
    expect(initialForm(view())).toMatchObject({ attendeeIds: [], projectId: "" });
  });
  it("patches the attendees and project only when they change", () => {
    const e = view({ attendeeIds: ["a", "b"], projectId: "p1" });
    const form = initialForm(e);
    expect(buildPatch(form, e, "edit")).toEqual({});
    expect(buildPatch({ ...form, attendeeIds: ["b", "a"] }, e, "edit")).toEqual({});
    expect(buildPatch({ ...form, attendeeIds: ["a"] }, e, "edit")).toEqual({ attendeeIds: ["a"] });
    expect(buildPatch({ ...form, projectId: "" }, e, "edit")).toEqual({ projectId: null });
    expect(buildPatch({ ...form, projectId: "p2" }, e, "edit")).toEqual({ projectId: "p2" });
  });
  it("leaves them out of an approver's coding edit", () => {
    const e = view();
    expect(buildPatch({ ...initialForm(e), attendeeIds: ["a"], projectId: "p1" }, e, "coding")).toEqual({});
  });
  it("shows the attendee picker for a team meal, a filled list or the check", () => {
    const e = view();
    expect(showsAttendees(e, initialForm(e))).toBe(false);
    expect(showsAttendees(view({ teamMeal: true }), initialForm(e))).toBe(true);
    expect(showsAttendees(e, { ...initialForm(e), attendeeIds: ["a"] })).toBe(true);
    const checked = view({ checks: [{ code: "team_meal_attendees", level: "warning", message: "x" }] });
    expect(showsAttendees(checked, initialForm(checked))).toBe(true);
  });
});
