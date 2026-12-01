import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { listAllGroups } from "~/lib/groups.server";
import { orderGroupsForPicker } from "~/lib/group-kind";
import { parsePageParam } from "~/lib/pagination";
import type { CardOption, CategoryOption, ChargeRow, ExpenseRow, ExpenseView, GroupRow, PersonRow } from "../components/types";
import { toExpenseRow, toExpenseView } from "../components/view";
import { canFileOnCard, isCardHolderGroup, type ExpenseViewer } from "../lib/access";
import { CARD_HOLDER_WHERE } from "../lib/cards.server";
import { ExpenseError } from "../lib/errors";
import { countExpenses, getExpense, listCards, listCategories, listCharges, listExpenses, type ChargeState } from "../lib/expenses.server";
import { getChargeForFiling } from "../lib/charge-filing.server";
import { parseExpenseFilters } from "../lib/filters";
import { memberRedirect, pickTab, reviewRedirect, surfaceTabs, type ExpenseSurface, type ExpensesTab } from "../lib/surface";
import { guardExpenses } from "./guard.server";

const CHARGE_FILTERS: Record<string, ChargeState> = { needs: "needs_receipt", matched: "matched" };

function notFound(e: unknown): never {
  if (e instanceof ExpenseError) throw new Response("Not found", { status: 404 });
  throw e;
}

const person = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

function toCardOption(c: Awaited<ReturnType<typeof listCards>>[number]): CardOption {
  return {
    id: c.id,
    nickname: c.nickname,
    last4: c.last4,
    ownerId: c.ownerId,
    ownerName: person(c.owner),
    holderIds: c.holderIds,
    holderGroupIds: c.holderGroupIds,
    defaultCategoryId: c.defaultCategoryId,
    archived: c.archivedAt !== null,
  };
}

function toCategoryOption(c: Awaited<ReturnType<typeof listCategories>>[number]): CategoryOption {
  return { id: c.id, label: c.label, chartString: c.chartString, hints: c.hints, archived: c.archivedAt !== null };
}

async function namesFor(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(users.map((u) => [u.id, person(u)]));
}

async function loadExpenseParam(viewer: ExpenseViewer, id: string | null): Promise<ExpenseView | null> {
  if (!id) return null;
  try {
    return toExpenseView(await getExpense(viewer, id));
  } catch (e) {
    if (e instanceof ExpenseError) return null;
    throw e;
  }
}

async function loadCardsTab(viewer: ExpenseViewer, params: URLSearchParams, cards: CardOption[], request: Request) {
  const visible = cards.filter((c) => viewer.isCore || viewer.ownedCardIds.includes(c.id));
  const requested = params.get("card");
  const selected = visible.find((c) => c.id === requested) ?? visible.find((c) => !c.archived) ?? visible[0] ?? null;
  const chargeFilter = params.get("charges") === "needs" || params.get("charges") === "matched" ? (params.get("charges") as string) : "all";

  let charges: ChargeRow[] = [];
  let candidates: ExpenseRow[] = [];
  if (selected) {
    const rows = await listCharges(viewer, selected.id, { state: CHARGE_FILTERS[chargeFilter] });
    const names = await namesFor(rows.flatMap((r) => (r.expense ? [r.expense.submitterId] : [])));
    charges = rows.map((r) => ({
      id: r.id,
      postedAt: r.postedAt.toISOString().slice(0, 10),
      merchant: r.merchant,
      amountCents: r.amountCents,
      state: r.state,
      expenseId: r.expense?.id ?? null,
      expenseMerchant: r.expense?.merchant ?? null,
      filedBy: r.expense ? (names.get(r.expense.submitterId) ?? null) : null,
    }));
    const approved = await listExpenses(viewer, viewer.isStaff || viewer.isCore ? "all" : "approvals", {
      status: ["APPROVED"],
      cardId: selected.id,
    });
    candidates = approved.filter((e) => !e.matched && e.paidWith === "STAFF_CARD").map(toExpenseRow);
  }

  const [people, allGroups] = viewer.isCore
    ? await Promise.all([
        prisma.user.findMany({
          where: CARD_HOLDER_WHERE,
          select: { id: true, firstName: true, lastName: true, adminMembership: { select: { isStaff: true } } },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        }),
        listAllGroups(request),
      ])
    : [[], []];
  const members: PersonRow[] = people.map((u) => ({ id: u.id, name: person(u) }));
  const staff: PersonRow[] = people.filter((u) => u.adminMembership?.isStaff).map((u) => ({ id: u.id, name: person(u) }));
  const groups: GroupRow[] = orderGroupsForPicker(allGroups.filter((g) => !g.archived && isCardHolderGroup(g))).map((g) => ({
    id: g.id,
    name: g.name,
    memberCount: g.memberIds.length,
  }));
  return { cards: visible, selectedCardId: selected?.id ?? null, chargeFilter, charges, candidates, members, staff, groups };
}

export const ALL_PAGE_SIZE = 50;

export async function loadExpensesPage(request: Request, surface: ExpenseSurface) {
  const guard = await guardExpenses(request, { write: false, page: true });
  if (!guard.ok) throw guard.response;
  const { viewer } = guard;
  const params = new URL(request.url).searchParams;
  const tabs = surfaceTabs(viewer, surface);
  if (surface === "review" && !viewer.isCore) throw new Response("Not found", { status: 404 });

  const requested = params.get("expense");
  const expenseParam = await loadExpenseParam(viewer, requested);
  const to = surface === "member" ? memberRedirect(viewer, params, expenseParam) : reviewRedirect(viewer, expenseParam);
  if (to) throw redirect(to);

  const tab: ExpensesTab | null = pickTab(tabs, params.get("tab"));
  if (!tab) throw new Response("Not found", { status: 404 });

  const [cardRows, categoryRows] = await Promise.all([
    listCards(viewer, { includeArchived: tab === "cards" || tab === "all" }),
    listCategories({ includeArchived: tab === "cards" || tab === "all" }),
  ]);
  const allCards = cardRows.map(toCardOption);
  const categories = categoryRows.map(toCategoryOption);
  const fileableCards = allCards.filter((c) => canFileOnCard(viewer, { ...c, archivedAt: c.archived ? new Date() : null }));

  const scope = tab === "approvals" ? "approvals" : tab === "all" ? "all" : "mine";
  const filters = tab === "all" ? parseExpenseFilters(params) : {};
  const page = parsePageParam(params.get("page"));
  const [listed, total] = await Promise.all([
    tab === "cards" ? [] : listExpenses(viewer, scope, tab === "all" ? { ...filters, limit: ALL_PAGE_SIZE, offset: (page - 1) * ALL_PAGE_SIZE } : filters),
    tab === "all" ? countExpenses(viewer, scope, filters) : null,
  ]);
  const rows = listed.map(toExpenseRow);

  const chargeId = params.get("charge");
  const [expense, charge] = await Promise.all([
    requested ? expenseParam : loadExpenseParam(viewer, tab === "approvals" ? (rows[0]?.id ?? null) : null),
    chargeId ? getChargeForFiling(viewer, chargeId).catch(notFound) : null,
  ]);

  const terms =
    tab === "all"
      ? (await prisma.term.findMany({ select: { id: true, code: true }, orderBy: { sortKey: "desc" } }))
      : [];

  return {
    surface,
    viewer: { userId: viewer.userId, isCore: viewer.isCore, isStaff: viewer.isStaff, ownedCardIds: [...viewer.ownedCardIds] },
    tabs,
    tab,
    rows,
    expense,
    charge,
    fileableCards,
    allCards: tab === "all" ? allCards : [],
    categories,
    terms,
    allPage: total === null ? null : { page, pageSize: ALL_PAGE_SIZE, total },
    cardsTab: tab === "cards" ? await loadCardsTab(viewer, params, allCards, request) : null,
  };
}

export type ExpensesLoaderData = Awaited<ReturnType<typeof loadExpensesPage>>;
