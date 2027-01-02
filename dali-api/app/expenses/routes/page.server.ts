import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { resolvePhotoUrl } from "~/lib/photo";
import { listAllGroups } from "~/lib/groups.server";
import { orderGroupsForPicker } from "~/lib/group-kind";
import { parsePageParam } from "~/lib/pagination";
import type { CardOption, CategoryOption, ChargeRow, ExpenseRow, ExpenseView, FilingOptions, GroupRow, PersonRow } from "../components/types";
import { toExpenseRow, toExpenseView } from "../components/view";
import { canFileOnCard, isCardHolderGroup, type ExpenseViewer } from "../lib/access";
import { CARD_HOLDER_WHERE } from "../lib/cards.server";
import { ExpenseError } from "../lib/errors";
import { countExpensesByStatus, getExpense, latestImportBatch, listCards, listCategories, listCharges, listExpenses, type ChargeState } from "../lib/expenses.server";
import { cardHolderIds } from "../lib/card-holders.server";
import { listFilingOptions } from "../lib/filing-options.server";
import { getChargeForFiling } from "../lib/charge-filing.server";
import { parseExpenseFilters } from "../lib/filters";
import { memberRedirect, pickTab, reviewRedirect, surfaceTabs, type ExpenseSurface, type ExpensesTab } from "../lib/surface";
import { guardExpenses } from "./guard.server";

const CHARGE_FILTERS: Record<string, ChargeState> = { needs: "needs_receipt", waiting: "waiting", matched: "matched" };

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

async function usersFor(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  return prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, firstName: true, lastName: true, photoUrl: true } });
}

async function namesFor(ids: string[]): Promise<Map<string, string>> {
  return new Map((await usersFor(ids)).map((u) => [u.id, person(u)]));
}

async function loadExpenseParam(viewer: ExpenseViewer, id: string | null): Promise<ExpenseView | null> {
  if (!id) return null;
  try {
    const view = toExpenseView(await getExpense(viewer, id));
    if (view.attendeeIds.length === 0) return view;
    const names = await namesFor(view.attendeeIds);
    return { ...view, attendeeNames: view.attendeeIds.map((a) => names.get(a)).filter((n): n is string => Boolean(n)) };
  } catch (e) {
    if (e instanceof ExpenseError) return null;
    throw e;
  }
}

async function loadCardsTab(viewer: ExpenseViewer, params: URLSearchParams, cards: CardOption[], request: Request) {
  const visible = cards.filter((c) => viewer.isCore || viewer.ownedCardIds.includes(c.id));
  const requested = params.get("card");
  const selected = visible.find((c) => c.id === requested) ?? visible.find((c) => !c.archived) ?? visible[0] ?? null;
  const chargeFilter = ["needs", "waiting", "matched"].includes(params.get("charges") ?? "") ? (params.get("charges") as string) : "all";

  let charges: ChargeRow[] = [];
  let openCharges: ChargeRow[] = [];
  let candidates: ExpenseRow[] = [];
  let holders: PersonRow[] = [];
  let lastBatch: { id: string; count: number; importedAt: string } | null = null;
  if (selected) {
    const approved = await listExpenses(viewer, viewer.isStaff || viewer.isCore ? "all" : "approvals", {
      status: ["APPROVED"],
      cardId: selected.id,
    });
    candidates = approved.filter((e) => !e.matched && e.paidWith === "STAFF_CARD").map(toExpenseRow);

    const rows = await listCharges(viewer, selected.id, { state: CHARGE_FILTERS[chargeFilter] });
    const needsRows =
      chargeFilter === "needs" || chargeFilter === "all"
        ? rows.filter((r) => r.state === "needs_receipt")
        : candidates.length > 0
          ? await listCharges(viewer, selected.id, { state: "needs_receipt" })
          : [];
    const holderIds = (await cardHolderIds(selected)).filter((id) => id !== viewer.userId);
    const users = await usersFor([...[...rows, ...needsRows].flatMap((r) => (r.expense ? [r.expense.submitterId] : [])), ...holderIds]);
    const names = new Map(users.map((u) => [u.id, person(u)]));
    const toRow = (r: (typeof rows)[number]): ChargeRow => ({
      id: r.id,
      postedAt: r.postedAt.toISOString().slice(0, 10),
      merchant: r.merchant,
      amountCents: r.amountCents,
      state: r.state,
      canReview: r.canReview,
      expenseId: r.expense?.id ?? null,
      expenseMerchant: r.expense?.merchant ?? null,
      filedBy: r.expense ? (names.get(r.expense.submitterId) ?? null) : null,
    });
    charges = rows.map(toRow);
    openCharges = needsRows.map(toRow);
    holders = (
      await Promise.all(
        users
          .filter((u) => holderIds.includes(u.id))
          .map(async (u) => ({ id: u.id, name: person(u), photoUrl: await resolvePhotoUrl(u.photoUrl) })),
      )
    )
      .filter((h) => h.name)
      .sort((a, b) => a.name.localeCompare(b.name));
    const batch = (await latestImportBatch(selected.id)) ?? null;
    lastBatch = batch ? { id: batch.id, count: batch.count, importedAt: batch.importedAt.toISOString() } : null;
  }

  const [people, allGroups] = viewer.isCore
    ? await Promise.all([
        prisma.user.findMany({
          where: CARD_HOLDER_WHERE,
          select: { id: true, firstName: true, lastName: true, photoUrl: true, adminMembership: { select: { isStaff: true } } },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        }),
        listAllGroups(request),
      ])
    : [[], []];
  const members: PersonRow[] = await Promise.all(
    people.map(async (u) => ({ id: u.id, name: person(u), photoUrl: await resolvePhotoUrl(u.photoUrl) })),
  );
  const staffIds = new Set(people.filter((u) => u.adminMembership?.isStaff).map((u) => u.id));
  const staff = members.filter((m) => staffIds.has(m.id));
  const groups: GroupRow[] = orderGroupsForPicker(allGroups.filter((g) => !g.archived && isCardHolderGroup(g))).map((g) => ({
    id: g.id,
    name: g.name,
    memberCount: g.memberIds.length,
  }));
  return { cards: visible, selectedCardId: selected?.id ?? null, chargeFilter, charges, openCharges, candidates, holders, lastBatch, members, staff, groups };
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
  const [listed, statusCounts] = await Promise.all([
    tab === "cards" ? [] : listExpenses(viewer, scope, tab === "all" ? { ...filters, limit: ALL_PAGE_SIZE, offset: (page - 1) * ALL_PAGE_SIZE } : filters),
    tab === "all" ? countExpensesByStatus(viewer, scope, filters) : null,
  ]);
  const rows = listed.map(toExpenseRow);
  const total =
    statusCounts &&
    Object.entries(statusCounts).reduce(
      (n, [status, count]) => (filters.status && !(filters.status as string[]).includes(status) ? n : n + count),
      0,
    );

  const chargeId = params.get("charge");
  const [expense, charge] = await Promise.all([
    requested ? expenseParam : loadExpenseParam(viewer, tab === "approvals" ? (rows[0]?.id ?? null) : null),
    chargeId ? getChargeForFiling(viewer, chargeId).catch(notFound) : null,
  ]);

  const filing: FilingOptions =
    expense && expense.submitterId === viewer.userId && (expense.status === "DRAFT" || expense.status === "RETURNED")
      ? await listFilingOptions(viewer)
      : { people: [], projects: [] };

  const terms =
    tab === "all"
      ? await Promise.all([
          prisma.term.findMany({ select: { id: true, code: true }, orderBy: { sortKey: "desc" } }),
          currentTerm(request),
        ]).then(([all, current]) => all.map((t) => ({ ...t, isCurrent: t.id === current?.id })))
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
    filing,
    allCards: tab === "all" ? allCards : [],
    categories,
    terms,
    statusCounts,
    allPage: total === null ? null : { page, pageSize: ALL_PAGE_SIZE, total },
    cardsTab: tab === "cards" ? await loadCardsTab(viewer, params, allCards, request) : null,
  };
}

export type ExpensesLoaderData = Awaited<ReturnType<typeof loadExpensesPage>>;
