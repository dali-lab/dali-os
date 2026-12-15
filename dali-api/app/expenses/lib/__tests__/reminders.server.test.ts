import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  notify: vi.fn(),
  flag: vi.fn(),
  resolveGroupMembers: vi.fn(),
  approverUserIds: vi.fn(),
  prisma: {
    cardStatementCharge: { findUnique: vi.fn() },
    notification: { findMany: vi.fn() },
    expense: { findMany: vi.fn() },
    adminMembership: { findMany: vi.fn() },
    expenseCard: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: m.prisma }));
vi.mock("~/lib/notify.server", () => ({ notify: m.notify }));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: m.resolveGroupMembers }));
vi.mock("../expenses.server", () => ({
  approverUserIds: m.approverUserIds,
  expenseLink: (id: string) => `/expenses?expense=${id}`,
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: m.flag }));

import type { ExpenseViewer } from "../access";
import { requestReceipt, runFilerNudges, runReviewReminders, runStatementReminders, runUnpaidExpenseReminders } from "../reminders.server";

const viewer = (over: Partial<ExpenseViewer> = {}): ExpenseViewer => ({ userId: "owner", isCore: false, isStaff: false, ownedCardIds: ["c1"], ...over });
const charge = (over: Record<string, unknown> = {}) => ({
  id: "ch1",
  merchant: "Staples",
  amount: { toString: () => "12.50" },
  cardId: "c1",
  expense: null,
  card: { id: "c1", nickname: "Social", ownerId: "owner", holderIds: ["h1", "h2"], holderGroupIds: [] as string[] },
  ...over,
});
const NOW = new Date("2026-11-20T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  m.notify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
  m.flag.mockResolvedValue(true);
  m.prisma.cardStatementCharge.findUnique.mockResolvedValue(charge());
  m.prisma.notification.findMany.mockResolvedValue([]);
});

describe("requestReceipt", () => {
  it("notifies holders but not the requester, linking to the charge", async () => {
    const res = await requestReceipt(viewer({ userId: "owner" }), "ch1", NOW);
    expect(res).toEqual({ notified: 2 });
    const arg = m.notify.mock.calls[0][0];
    expect(arg.eventType).toBe("expense.needs_receipt");
    expect(arg.recipients).toEqual([{ userId: "h1" }, { userId: "h2" }]);
    expect(arg.message.link).toBe("/expenses?charge=ch1");
    expect(arg.message.dedupKey).toMatch(/^expense-needs-receipt:ch1:/);
    expect(arg.message.title).toContain("$12.50");
  });

  it("also notifies members of the card's holder groups, once each", async () => {
    m.prisma.cardStatementCharge.findUnique.mockResolvedValue(
      charge({ card: { id: "c1", nickname: "Social", ownerId: "owner", holderIds: ["h1"], holderGroupIds: ["g1", "g2"] } }),
    );
    m.resolveGroupMembers.mockImplementation(async (id: string) => (id === "g1" ? ["h1", "m1"] : ["m2", "owner"]));
    const res = await requestReceipt(viewer({ userId: "owner" }), "ch1", NOW);
    expect(m.resolveGroupMembers.mock.calls.map((c) => c[0])).toEqual(["g1", "g2"]);
    expect(m.notify.mock.calls[0][0].recipients).toEqual([{ userId: "h1" }, { userId: "m1" }, { userId: "m2" }]);
    expect(res.notified).toBe(3);
  });

  it("includes the owner when Core asks", async () => {
    const res = await requestReceipt(viewer({ userId: "core", isCore: true, ownedCardIds: [] }), "ch1", NOW);
    expect(res.notified).toBe(3);
  });

  it("does not re-notify within 24 hours", async () => {
    m.prisma.notification.findMany.mockResolvedValue([{ recipientUserId: "h1" }, { recipientUserId: "h2" }]);
    expect(await requestReceipt(viewer(), "ch1", NOW)).toEqual({ notified: 0 });
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.prisma.notification.findMany.mock.calls[0][0].where.createdAt.gt).toEqual(new Date("2026-11-19T12:00:00Z"));
  });

  it("skips only the holders who were asked in the last 24 hours", async () => {
    m.prisma.notification.findMany.mockResolvedValue([{ recipientUserId: "h1" }]);
    expect(await requestReceipt(viewer(), "ch1", NOW)).toEqual({ notified: 1 });
    expect(m.notify.mock.calls[0][0].recipients).toEqual([{ userId: "h2" }]);
  });

  it("notifies only the chosen holder", async () => {
    const res = await requestReceipt(viewer(), "ch1", NOW, { userId: "h2" });
    expect(res).toEqual({ notified: 1 });
    expect(m.notify.mock.calls[0][0].recipients).toEqual([{ userId: "h2" }]);
  });

  it("lets a request name the card owner, and a group member", async () => {
    m.prisma.cardStatementCharge.findUnique.mockResolvedValue(
      charge({ card: { id: "c1", nickname: "Social", ownerId: "owner", holderIds: [], holderGroupIds: ["g1"] } }),
    );
    m.resolveGroupMembers.mockResolvedValue(["m1"]);
    await requestReceipt(viewer({ userId: "core", isCore: true, ownedCardIds: [] }), "ch1", NOW, { userId: "owner" });
    await requestReceipt(viewer({ userId: "core", isCore: true, ownedCardIds: [] }), "ch1", NOW, { userId: "m1" });
    expect(m.notify.mock.calls.map((c) => c[0].recipients)).toEqual([[{ userId: "owner" }], [{ userId: "m1" }]]);
  });

  it("rejects a person who does not hold the card", async () => {
    await expect(requestReceipt(viewer(), "ch1", NOW, { userId: "stranger" })).rejects.toMatchObject({ code: "invalid" });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("does not notify the requester even when named", async () => {
    expect(await requestReceipt(viewer({ userId: "owner" }), "ch1", NOW, { userId: "owner" })).toEqual({ notified: 0 });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("rejects people who neither own the card nor are Core", async () => {
    await expect(requestReceipt(viewer({ userId: "x", ownedCardIds: [] }), "ch1", NOW)).rejects.toMatchObject({ code: "not_found" });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("rejects a missing charge and one that already has an expense", async () => {
    m.prisma.cardStatementCharge.findUnique.mockResolvedValueOnce(null);
    await expect(requestReceipt(viewer(), "nope", NOW)).rejects.toMatchObject({ code: "not_found" });
    m.prisma.cardStatementCharge.findUnique.mockResolvedValueOnce(charge({ expense: { id: "e1" } }));
    await expect(requestReceipt(viewer(), "ch1", NOW)).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("runUnpaidExpenseReminders", () => {
  const exp = (id: string, daysAgo: number) => ({
    id,
    merchant: "Acme",
    total: { toString: () => "40.00" },
    decidedAt: new Date(NOW.getTime() - daysAgo * 86_400_000),
    submitter: { firstName: "Ada", lastName: "Lovelace" },
  });

  beforeEach(() => {
    m.prisma.adminMembership.findMany.mockResolvedValue([{ userId: "s1" }, { userId: "s2" }]);
  });

  it("does nothing when the flag is off", async () => {
    m.flag.mockResolvedValue(false);
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(res).toEqual({ items: 0, note: "expenses flag is off" });
    expect(m.prisma.expense.findMany).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("selects approved own-card expenses decided before the cutoff", async () => {
    m.prisma.expense.findMany.mockResolvedValue([]);
    await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: { unpaidAfterDays: 7 } });
    expect(m.prisma.expense.findMany.mock.calls[0][0].where).toEqual({
      status: "APPROVED",
      paidWith: "OWN_CARD",
      decidedAt: { lte: new Date("2026-11-13T12:00:00Z") },
    });
  });

  it("defaults to 14 days", async () => {
    m.prisma.expense.findMany.mockResolvedValue([]);
    await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(m.prisma.expense.findMany.mock.calls[0][0].where.decidedAt.lte).toEqual(new Date("2026-11-06T12:00:00Z"));
  });

  it("notifies staff with a key that is stable within an interval and new in the next", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 15)]);
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(res.items).toBe(1);
    const first = m.notify.mock.calls[0][0];
    expect(first.eventType).toBe("expense.unpaid_reminder");
    expect(first.recipients).toEqual([{ userId: "s1" }, { userId: "s2" }]);
    expect(first.message.dedupKey).toBe("expense-unpaid:e1:1");
    expect(first.message.link).toBe("/expenses?expense=e1");

    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 20)]);
    await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(m.notify.mock.calls[1][0].message.dedupKey).toBe("expense-unpaid:e1:1");

    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 29)]);
    await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(m.notify.mock.calls[2][0].message.dedupKey).toBe("expense-unpaid:e1:2");
  });

  it("counts only expenses that produced a new notification", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 15), exp("e2", 16)]);
    m.notify.mockResolvedValueOnce({ inApp: 0, emailed: 0, slackDmed: 0 }).mockResolvedValueOnce({ inApp: 2, emailed: 0, slackDmed: 0 });
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(res.items).toBe(1);
  });

  it("throws when expenses are waiting and there is no staff to notify", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 15), exp("e2", 16)]);
    m.prisma.adminMembership.findMany.mockResolvedValue([]);
    await expect(runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} })).rejects.toThrow(
      "No staff to notify about 2 unpaid expenses",
    );
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("does not look up staff when nothing is waiting", async () => {
    m.prisma.expense.findMany.mockResolvedValue([]);
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(res.items).toBe(0);
    expect(m.prisma.adminMembership.findMany).not.toHaveBeenCalled();
  });

  it("counts a failed reminder and keeps going", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 15), exp("e2", 16)]);
    m.notify.mockRejectedValueOnce(new Error("db down"));
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(m.notify).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ items: 1, failed: 1, errors: ["expense e1: db down"] });
  });

  it("counts a reminder that only went out by email", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 15)]);
    m.notify.mockResolvedValueOnce({ inApp: 0, emailed: 2, slackDmed: 0 });
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(res.items).toBe(1);
  });

  it("says so when the run stopped at the cap", async () => {
    m.prisma.expense.findMany.mockResolvedValue(Array.from({ length: 200 }, (_, i) => exp(`e${i}`, 15)));
    const res = await runUnpaidExpenseReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(res.note).toBe("checked only the oldest 200 expenses");
  });
});

const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

describe("runReviewReminders", () => {
  const exp = (id: string, daysAgo: number) => ({
    id,
    submitterId: "filer",
    paidWith: "STAFF_CARD",
    merchant: "Acme",
    total: { toString: () => "40.00" },
    submittedAt: ago(daysAgo),
    card: { ownerId: "owner", archivedAt: null },
  });
  const run = (settings = { afterDays: 3, everyDays: 7 }) => runReviewReminders({ now: NOW, lastSuccessAt: null, settings });

  beforeEach(() => {
    m.approverUserIds.mockResolvedValue(["s1", "owner"]);
  });

  it("does nothing when the flag is off", async () => {
    m.flag.mockResolvedValue(false);
    expect(await run()).toEqual({ items: 0, note: "expenses flag is off" });
    expect(m.prisma.expense.findMany).not.toHaveBeenCalled();
  });

  it("only looks at submitted expenses older than the cutoff", async () => {
    m.prisma.expense.findMany.mockResolvedValue([]);
    await run();
    expect(m.prisma.expense.findMany.mock.calls[0][0].where).toEqual({ status: "SUBMITTED", submittedAt: { lte: ago(3) } });
  });

  it("reminds the approvers with a link and a bucket that changes once per window", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 4), exp("e2", 11)]);
    const res = await run();
    expect(res).toMatchObject({ items: 2, failed: 0 });
    const [first, second] = m.notify.mock.calls.map((c) => c[0]);
    expect(first).toMatchObject({
      eventType: "expense.review_reminder",
      recipients: [{ userId: "s1" }, { userId: "owner" }],
      message: { title: "Waiting for review: Acme $40.00", link: "/expenses?expense=e1", dedupKey: "expense-review:e1:0" },
    });
    expect(second.message.dedupKey).toBe("expense-review:e2:1");
  });

  it("skips an expense with no approver", async () => {
    m.approverUserIds.mockResolvedValue([]);
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 4)]);
    expect(await run()).toMatchObject({ items: 0 });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("counts a failed expense and keeps going", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", 4), exp("e2", 5)]);
    m.notify.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ inApp: 1, emailed: 0, slackDmed: 0 });
    expect(await run()).toMatchObject({ items: 1, failed: 1 });
  });
});

describe("runFilerNudges", () => {
  const exp = (id: string, status: string, daysAgo: number) => ({
    id,
    submitterId: "filer",
    status,
    merchant: null,
    total: null,
    updatedAt: ago(daysAgo),
  });
  const run = () => runFilerNudges({ now: NOW, lastSuccessAt: null, settings: { idleDays: 7 } });

  it("does nothing when the flag is off", async () => {
    m.flag.mockResolvedValue(false);
    expect(await run()).toEqual({ items: 0, note: "expenses flag is off" });
  });

  it("only looks at idle drafts and returned expenses", async () => {
    m.prisma.expense.findMany.mockResolvedValue([]);
    await run();
    expect(m.prisma.expense.findMany.mock.calls[0][0].where).toEqual({
      status: { in: ["DRAFT", "RETURNED"] },
      updatedAt: { lte: ago(7) },
    });
  });

  it("words the nudge by status and tells only the filer", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", "DRAFT", 8), exp("e2", "RETURNED", 16)]);
    expect(await run()).toMatchObject({ items: 2 });
    const [draft, returned] = m.notify.mock.calls.map((c) => c[0]);
    expect(draft).toMatchObject({ eventType: "expense.idle_nudge", recipients: [{ userId: "filer" }] });
    expect(draft.message.title).toBe("Not submitted yet: Expense");
    expect(returned.message.title).toBe("Still returned: Expense");
    expect(draft.message.dedupKey).not.toBe(returned.message.dedupKey);
  });

  it("keys the nudge to the last edit so an edit restarts the window", async () => {
    m.prisma.expense.findMany.mockResolvedValue([exp("e1", "DRAFT", 8)]);
    await run();
    const first = m.notify.mock.calls[0][0].message.dedupKey;
    m.prisma.expense.findMany.mockResolvedValue([{ ...exp("e1", "DRAFT", 8), updatedAt: ago(7.5) }]);
    await run();
    expect(m.notify.mock.calls[1][0].message.dedupKey).not.toBe(first);
  });
});

describe("runStatementReminders", () => {
  const card = { id: "c1", nickname: "Programs Visa", last4: "4821", ownerId: "owner" };
  const run = (now: Date, dayOfMonth = 5) => runStatementReminders({ now, lastSuccessAt: null, settings: { dayOfMonth } });

  beforeEach(() => {
    m.prisma.expenseCard.findMany.mockResolvedValue([card]);
  });

  it("does nothing when the flag is off", async () => {
    m.flag.mockResolvedValue(false);
    expect(await run(NOW)).toEqual({ items: 0, note: "expenses flag is off" });
  });

  it("waits for the day of the month", async () => {
    expect(await run(new Date("2026-11-04T12:00:00Z"))).toEqual({ items: 0 });
    expect(m.prisma.expenseCard.findMany).not.toHaveBeenCalled();
  });

  it("tells each active card's owner once per month", async () => {
    expect(await run(NOW)).toMatchObject({ items: 1 });
    expect(m.prisma.expenseCard.findMany.mock.calls[0][0].where).toEqual({ archivedAt: null });
    expect(m.notify.mock.calls[0][0]).toMatchObject({
      eventType: "expense.statement_reminder",
      recipients: [{ userId: "owner" }],
      message: {
        title: "Upload this month's statement for Programs Visa \u00b7\u00b74821",
        link: "/core/expenses?tab=cards&card=c1",
        dedupKey: "expense-statement:c1:2026-11",
      },
    });
  });
});
