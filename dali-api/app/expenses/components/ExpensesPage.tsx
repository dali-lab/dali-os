import { Skeleton } from "~/components/ui/Skeleton";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { SectionHeading } from "~/components/SectionHeading";
import { PageTitle } from "~/components/PageTitle";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import { useEffect, useRef, useState } from "react";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { PagerLinks } from "~/components/ui/Pager";
import { Tabs, type TabItem } from "~/components/ui/Tabs";
import { useToast } from "~/components/ui/toast";
import { ClipboardCheck, CreditCard, Receipt, Rows3 } from "lucide-react";
import { cn } from "~/lib/cn";
import type { ExpensesLoaderData } from "../routes/page.server";
import { tabHref } from "../lib/surface";
import { FILTER_KEYS } from "../lib/filters";
import { AllExpensesFilters } from "./AllExpensesFilters";
import { CardsTab } from "./CardsTab";
import { DropZone } from "./DropZone";
import { ExpenseCard } from "./ExpenseCard";
import { ExpenseQueue, ExpenseTable } from "./ExpenseList";
import { NoReceiptForm, type NoReceiptCharge } from "./NoReceiptForm";
import { formatCents } from "../lib/money";
import { formatDay } from "./format";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { TAB_LABELS, allPageSummary, expenseStats, filterRows, nextInQueue, pageHref, type PaidFilter } from "./page-model";
import { useExpenseActions } from "./useExpenseActions";
import { useReceiptIntake } from "./useReceiptIntake";

const TAB_ICONS = { yours: Receipt, approvals: ClipboardCheck, all: Rows3, cards: CreditCard } as const;

export function ExpensesPage({ data }: { data: ExpensesLoaderData }) {
  const { panel } = useOsChrome();
  const toast = useToast();
  const [params, setParams] = useQueuedSearchParams();
  const [noReceiptOpen, setNoReceiptOpen] = useState(false);
  const [paidFilter, setPaidFilter] = useSearchParamChoice<PaidFilter>("paid", ["all", "STAFF_CARD", "OWN_CARD"], "all");
  const [createError, setCreateError] = useState<string | null>(null);
  const submitAfterCreate = useRef(false);
  const intakeRef = useRef<{ finish: () => void }>({ finish: () => {} });

  const patchParams = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { preventScrollReset: true },
    );

  const actions = useExpenseActions((intent, result) => {
    if (intent === "create" || intent === "create-no-receipt") intakeRef.current.finish();
    if (!result.ok) {
      if (intent === "create" || intent === "create-no-receipt") setCreateError(result.error);
      return;
    }
    setCreateError(null);
    if (intent === "create-no-receipt" && submitAfterCreate.current && result.expenseId) {
      submitAfterCreate.current = false;
      setNoReceiptOpen(false);
      patchParams({ expense: result.expenseId, charge: null });
      actions.submit("submit", { id: result.expenseId });
      return;
    }
    if ((intent === "create" || intent === "create-no-receipt") && result.expenseId) {
      setNoReceiptOpen(false);
      patchParams({ expense: result.expenseId, charge: null });
      return;
    }
    if (intent === "delete") patchParams({ expense: null });
    if (result.message) toast.success(result.message);
  });

  const intake = useReceiptIntake(actions, { cardId: data.charge?.cardId });
  intakeRef.current = intake;

  const tabs: TabItem[] = (Object.keys(TAB_LABELS) as (keyof typeof TAB_LABELS)[])
    .filter((t) => data.tabs[t])
    .map((t) => ({ label: TAB_LABELS[t], icon: TAB_ICONS[t], href: tabHref(data.surface, t, data.tabs), active: data.tab === t }));

  const open = (id: string) => patchParams({ expense: id });
  const close = () => patchParams({ expense: null });
  const inline = data.tab === "approvals";
  const review = data.surface === "review";
  const nextId = inline && data.expense ? nextInQueue(data.rows, data.expense.id) : null;
  const modalOpen = Boolean(data.expense) && !inline;

  const card = data.expense && (
    <ExpenseCard
      key={`${data.expense.id}:${data.expense.status}`}
      expense={data.expense}
      viewer={data.viewer}
      cards={data.fileableCards.length ? data.fileableCards : []}
      filing={data.filing}
      categories={data.categories}
      actions={actions}
      onClose={close}
      onNext={nextId ? () => open(nextId) : undefined}
    />
  );

  const noReceiptCharge: NoReceiptCharge | null = data.charge;
  const stats = expenseStats(data.rows);
  const recent = filterRows(data.rows, paidFilter);

  useEffect(() => {
    if (!noReceiptOpen) submitAfterCreate.current = false;
  }, [noReceiptOpen]);

  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>{review ? "Expense review" : "Expenses"}</PageTitle>
      {!review && <p className="text-sm text-muted-foreground">Drop a receipt and the details fill in automatically.</p>}

      {tabs.length > 1 && <Tabs items={tabs} label="Expenses sections" />}

      {data.tab === "yours" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Waiting on staff" value={String(stats.waiting)} />
            <Stat label="Owed to you" value={formatCents(stats.owedCents)} />
          </div>
          {data.charge && (
            <div className={cn(panel, "flex flex-col gap-1 p-4")}>
              <p className="text-sm font-semibold text-foreground">Needs a receipt</p>
              <p className="text-sm text-muted-foreground">
                <span className="font-mono text-foreground">{data.charge.merchant}</span> · {formatCents(data.charge.amountCents)} on{" "}
                {formatDay(data.charge.postedAt)} · {data.charge.cardNickname} ··{data.charge.cardLast4}
              </p>
            </div>
          )}
          {intake.busy ? (
            <ReadingCard count={intake.count} />
          ) : (
            <DropZone
              onFiles={intake.start}
              onNoReceipt={() => setNoReceiptOpen(true)}
              disabled={actions.busy}
              error={intake.error ?? createError}
            />
          )}
          <section className="flex flex-col gap-3">
            <SectionHeading title="Recent" />
            {data.rows.length > 0 && (
                <FilterBar
                  columns={[
                    choiceFilter({
                      key: "paid",
                      label: "Paid with",
                      icon: CreditCard,
                      value: paidFilter === "all" ? null : paidFilter,
                      options: [
                        { value: "STAFF_CARD", label: "Staff card" },
                        { value: "OWN_CARD", label: "Personal card" },
                      ],
                      onChange: (next) => setPaidFilter(next ?? "all"),
                    }),
                  ]}
                  count={filterCountText(recent.length, data.rows.length, ["expense", "expenses"])}
                />
            )}
            <ExpenseTable
              rows={recent}
              onOpen={open}
              empty={
                data.rows.length > 0 ? (
                  <NoResults title="No expenses match" onClear={() => setPaidFilter("all")} />
                ) : (
                  <EmptyState art="receipt" title="No expenses yet">
                    Receipts you file or drop on this page show up here with their status.
                  </EmptyState>
                )
              }
            />
          </section>
        </>
      )}

      {data.tab === "approvals" && data.rows.length === 0 && !card && (
        <EmptyState art="receipt" title="Nothing is waiting on you">
          Expenses you review show up here.
        </EmptyState>
      )}

      {data.tab === "approvals" && (data.rows.length > 0 || card) && (
        <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <section className={cn(panel, "self-start overflow-hidden")} aria-label="In review">
            <ExpenseQueue
              rows={data.rows}
              onOpen={open}
              selectedId={data.expense?.id}
              empty={null}
            />
          </section>
          <section className={cn(panel, "p-5")}>{card ?? <p className="text-sm text-muted-foreground">Pick an expense to review.</p>}</section>
        </div>
      )}

      {data.tab === "all" && (
        <>
          <AllExpensesFilters
            params={params}
            onChange={(changes) => patchParams({ ...changes, expense: null, page: null })}
            cards={data.allCards}
            categories={data.categories}
            terms={data.terms}
            counts={data.statusCounts!}
          />
          <ExpenseTable
            rows={data.rows}
            onOpen={open}
            showFiler
            empty={
              FILTER_KEYS.some((key) => params.has(key)) ? (
                <NoResults title="No expenses match" onClear={() => setParams(new URLSearchParams({ tab: "all" }), { preventScrollReset: true })} />
              ) : (
                <EmptyState art="receipt" title="No expenses yet">
                  Expenses show up here once someone files one.
                </EmptyState>
              )
            }
          />
          {data.allPage && data.allPage.total > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-os-muted">{allPageSummary(data.allPage, data.rows.length)}</p>
              {data.allPage.total > data.allPage.pageSize && (
                <PagerLinks
                  page={data.allPage.page}
                  hasNext={data.allPage.page * data.allPage.pageSize < data.allPage.total}
                  hrefFor={(page) => pageHref(params, page)}
                  label="All expenses pages"
                  endLabel="End of expenses"
                />
              )}
            </div>
          )}
        </>
      )}

      {data.tab === "cards" && data.cardsTab && (
        <CardsTab
          viewer={data.viewer}
          categories={data.categories}
          tab={data.cardsTab}
          fileableCards={data.fileableCards}
          params={params}
          patchParams={patchParams}
          onOpenExpense={(id) => patchParams({ tab: review ? "all" : "yours", expense: id })}
        />
      )}

      <Modal open={modalOpen} onClose={close} labelledBy="expense-title" containerClassName={modalCardClass("full")}>
        <ModalHeader titleId="expense-title" title={data.expense?.merchant ?? "Expense"} onClose={close} />
        {modalOpen && card}
      </Modal>

      <Modal open={noReceiptOpen} onClose={() => setNoReceiptOpen(false)} labelledBy="no-receipt-title" containerClassName={modalCardClass("large")}>
        <ModalHeader titleId="no-receipt-title" title="No receipt" onClose={() => setNoReceiptOpen(false)} />
        <NoReceiptForm
          charge={noReceiptCharge}
          cards={data.fileableCards}
          categories={data.categories}
          busy={actions.busy}
          error={createError}
          onCancel={() => setNoReceiptOpen(false)}
          onFiles={(files) => {
            setNoReceiptOpen(false);
            void intake.start(files);
          }}
          onSubmit={(fields) => {
            submitAfterCreate.current = true;
            setCreateError(null);
            actions.submit("create-no-receipt", fields);
          }}
        />
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { card } = useOsChrome();
  return (
    <div className={cn(card, "flex flex-col gap-1 p-4")}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-2xl font-bold tabular-nums text-foreground">{value}</span>
    </div>
  );
}

export function ReadingCard({ count }: { count: number }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3 rounded-os-card bg-card p-6 border border-border">
      <p className="text-sm font-medium text-foreground">Reading {count} {count === 1 ? "receipt" : "receipts"}</p>
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-3 w-1/3" />
    </div>
  );
}
