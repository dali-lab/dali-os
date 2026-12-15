import { expenseTabs, type ExpenseTabs, type ExpenseViewer } from "./access";

export type ExpenseSurface = "member" | "review";
export type ExpensesTab = keyof ExpenseTabs;

export const MEMBER_PATH = "/expenses";
export const REVIEW_PATH = "/core/expenses";

const TAB_ORDER: ExpensesTab[] = ["yours", "approvals", "all", "cards"];
const REVIEW_TABS: ExpensesTab[] = ["approvals", "all", "cards"];
const NONE: ExpenseTabs = { yours: false, approvals: false, all: false, cards: false };

export function surfaceTabs(viewer: ExpenseViewer, surface: ExpenseSurface): ExpenseTabs {
  if (surface === "member") return { ...NONE, yours: true };
  if (!viewer.isCore) return NONE;
  return { ...expenseTabs(viewer), yours: false };
}

export function pickTab(tabs: ExpenseTabs, requested: string | null): ExpensesTab | null {
  const first = TAB_ORDER.find((t) => tabs[t]) ?? null;
  if (!requested) return first;
  const tab = TAB_ORDER.find((t) => t === requested);
  if (!tab) return first;
  if (tabs[tab]) return tab;
  return tabs.yours ? "yours" : null;
}

export function tabHref(surface: ExpenseSurface, tab: ExpensesTab, tabs: ExpenseTabs): string {
  const path = surface === "member" ? MEMBER_PATH : REVIEW_PATH;
  return pickTab(tabs, null) === tab ? path : `${path}?tab=${tab}`;
}

const withParams = (path: string, params: URLSearchParams) => {
  const q = params.toString();
  return q ? `${path}?${q}` : path;
};

export function memberRedirect(
  viewer: ExpenseViewer,
  params: URLSearchParams,
  expense: { submitterId: string } | null,
): string | null {
  if (!viewer.isCore) return null;
  const tab = params.get("tab");
  const reviewTab = REVIEW_TABS.some((t) => t === tab);
  const someoneElses = expense !== null && expense.submitterId !== viewer.userId;
  return reviewTab || someoneElses ? withParams(REVIEW_PATH, params) : null;
}

export function reviewRedirect(viewer: ExpenseViewer, expense: { id: string; submitterId: string } | null): string | null {
  if (expense && expense.submitterId === viewer.userId) return `${MEMBER_PATH}?expense=${encodeURIComponent(expense.id)}`;
  return null;
}
