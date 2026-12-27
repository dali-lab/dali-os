import { prisma } from "~/lib/db.server";
import { canViewCard, canViewExpense, canManageCategories } from "~/expenses/lib/access";
import { loadExpenseViewer } from "~/expenses/lib/viewer.server";
import type { VisibilityRule } from "../types";

export const EXPENSES_VISIBILITY = {
  "expenses-expense": async (event, viewer, request) => {
    const [reader, expense] = await Promise.all([
      loadExpenseViewer(viewer.userId, request),
      prisma.expense.findUnique({
        where: { id: event.entityId },
        select: { submitterId: true, paidWith: true, cardId: true },
      }),
    ]);
    if (!expense) return event.actorId === viewer.userId || reader.isCore || reader.isStaff;
    return canViewExpense(reader, expense);
  },
  "expenses-card": async (event, viewer, request) =>
    canViewCard(await loadExpenseViewer(viewer.userId, request), event.entityId),
  "expenses-category": async (_event, viewer, request) =>
    canManageCategories(await loadExpenseViewer(viewer.userId, request)),
} as const satisfies Record<string, VisibilityRule>;
