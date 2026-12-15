import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  loadExpenseViewer: vi.fn(),
  findExpense: vi.fn(),
  isAdmin: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: { expense: { findUnique: h.findExpense } } }));
vi.mock("~/expenses/lib/viewer.server", () => ({ loadExpenseViewer: h.loadExpenseViewer }));
vi.mock("~/lib/roles", () => ({ isAdmin: h.isAdmin, getUserRoles: h.getUserRoles }));

import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const row = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1", type: "x", entityType: "Expense", entityId: "x1", actorId: "filer", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n, ...over,
});
const request = new Request("http://x");
const reader = (over: Record<string, unknown> = {}) => ({ userId: "v", isCore: false, isStaff: false, ownedCardIds: [], ...over });
const expense = { submitterId: "filer", paidWith: "STAFF_CARD", cardId: "c1" };

beforeEach(() => {
  vi.resetAllMocks();
  h.loadExpenseViewer.mockResolvedValue(reader());
  h.findExpense.mockResolvedValue(expense);
});

describe("expenses-expense", () => {
  const rule = VISIBILITY["expenses-expense"]!;

  it("shows an expense event to the filer, staff, Core and the owner of its card", async () => {
    for (const who of [reader({ userId: "filer" }), reader({ isStaff: true }), reader({ isCore: true }), reader({ ownedCardIds: ["c1"] })]) {
      h.loadExpenseViewer.mockResolvedValue(who);
      expect(await rule(row(), { userId: who.userId }, request)).toBe(true);
    }
  });

  it("hides it from another member and from the owner of a different card", async () => {
    expect(await rule(row(), { userId: "v" }, request)).toBe(false);
    h.loadExpenseViewer.mockResolvedValue(reader({ ownedCardIds: ["c2"] }));
    expect(await rule(row(), { userId: "v" }, request)).toBe(false);
  });

  it("reads the expense and the viewer for the request", async () => {
    await rule(row({ entityId: "x9" }), { userId: "v" }, request);
    expect(h.findExpense).toHaveBeenCalledWith({ where: { id: "x9" }, select: { submitterId: true, paidWith: true, cardId: true } });
    expect(h.loadExpenseViewer).toHaveBeenCalledWith("v", request);
  });

  it("shows a deleted expense's event to its actor, staff and Core only", async () => {
    h.findExpense.mockResolvedValue(null);
    h.loadExpenseViewer.mockResolvedValue(reader({ userId: "filer" }));
    expect(await rule(row(), { userId: "filer" }, request)).toBe(true);
    h.loadExpenseViewer.mockResolvedValue(reader({ isStaff: true }));
    expect(await rule(row(), { userId: "v" }, request)).toBe(true);
    h.loadExpenseViewer.mockResolvedValue(reader({ isCore: true }));
    expect(await rule(row(), { userId: "v" }, request)).toBe(true);
    h.loadExpenseViewer.mockResolvedValue(reader());
    expect(await rule(row(), { userId: "v" }, request)).toBe(false);
  });
});

describe("expenses-card", () => {
  const rule = VISIBILITY["expenses-card"]!;

  it("shows card events to Core and the card's owner only", async () => {
    h.loadExpenseViewer.mockResolvedValue(reader({ isCore: true }));
    expect(await rule(row({ entityId: "c1" }), { userId: "v" }, request)).toBe(true);
    h.loadExpenseViewer.mockResolvedValue(reader({ ownedCardIds: ["c1"] }));
    expect(await rule(row({ entityId: "c1" }), { userId: "v" }, request)).toBe(true);
    expect(await rule(row({ entityId: "c2" }), { userId: "v" }, request)).toBe(false);
    h.loadExpenseViewer.mockResolvedValue(reader({ isStaff: true }));
    expect(await rule(row({ entityId: "c1" }), { userId: "v" }, request)).toBe(false);
  });
});

describe("expenses-category", () => {
  const rule = VISIBILITY["expenses-category"]!;

  it("shows category events to Core only", async () => {
    h.loadExpenseViewer.mockResolvedValue(reader({ isCore: true }));
    expect(await rule(row(), { userId: "v" }, request)).toBe(true);
    h.loadExpenseViewer.mockResolvedValue(reader({ isStaff: true }));
    expect(await rule(row(), { userId: "v" }, request)).toBe(false);
  });
});

describe("payroll-admin", () => {
  it("shows payroll and budget events to admins only", async () => {
    h.isAdmin.mockResolvedValue(true);
    expect(await VISIBILITY["payroll-admin"]!(row(), { userId: "v" }, request)).toBe(true);
    expect(h.isAdmin).toHaveBeenCalledWith("v");
    h.isAdmin.mockResolvedValue(false);
    expect(await VISIBILITY["payroll-admin"]!(row(), { userId: "v" }, request)).toBe(false);
  });
});

describe("payroll-time-entry-owner", () => {
  const rule = VISIBILITY["payroll-time-entry-owner"]!;

  it("shows a time entry event only to the member whose timesheet it is, even when someone else wrote it", async () => {
    const event = row({ entityType: "TimeEntry", actorId: "organizer", data: { userId: "member" } });
    expect(await rule(event, { userId: "member" }, request)).toBe(true);
    expect(await rule(event, { userId: "organizer" }, request)).toBe(false);
  });

  it("shows nothing when the payload has no owner", async () => {
    expect(await rule(row({ data: {} }), { userId: "member" }, request)).toBe(false);
    expect(await rule(row({ data: null }), { userId: "member" }, request)).toBe(false);
  });
});

describe("admin-feature-flags", () => {
  const rule = VISIBILITY["admin-feature-flags"]!;

  it("shows a flag change to Core and Admin, not to other members", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: true, isAdmin: false });
    expect(await rule(row(), { userId: "v" }, request)).toBe(true);
    h.getUserRoles.mockResolvedValue({ isCore: false, isAdmin: true });
    expect(await rule(row(), { userId: "v" }, request)).toBe(true);
    h.getUserRoles.mockResolvedValue({ isCore: false, isAdmin: false });
    expect(await rule(row(), { userId: "v" }, request)).toBe(false);
    expect(h.getUserRoles).toHaveBeenCalledWith("v", request);
  });
});
