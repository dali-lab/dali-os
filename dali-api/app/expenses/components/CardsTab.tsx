import { ListChecks, Plus } from "lucide-react";
import { FilterBar, choiceFilter } from "~/components/FilterBar";
import type { StatusMeaning } from "~/lib/status-meaning";
import { useRef, useState } from "react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { SectionHeading } from "~/components/SectionHeading";
import { Pill, StatusTag } from "~/components/ui/Pill";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Select } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { formatCents } from "../lib/money";
import { CardFormModal, CategoryFormModal } from "./CardForms";
import { cardLabel, formatDay } from "./format";
import { NoReceiptForm } from "./NoReceiptForm";
import { AskForReceipt } from "./AskForReceipt";
import { StatementUpload, type LastBatch } from "./StatementUpload";
import type { CardOption, CategoryOption, ChargeRow, ExpenseRow, GroupRow, ImportSummaryView, PersonRow, ViewerSummary } from "./types";
import { useExpenseActions } from "./useExpenseActions";

export type CardsTabData = {
  cards: CardOption[];
  selectedCardId: string | null;
  chargeFilter: string;
  charges: ChargeRow[];
  openCharges: ChargeRow[];
  candidates: ExpenseRow[];
  holders: PersonRow[];
  lastBatch: LastBatch | null;
  members: PersonRow[];
  staff: PersonRow[];
  groups: GroupRow[];
};

export const CHARGE_PILL: Record<ChargeRow["state"], { label: string; tone: StatusMeaning }> = {
  needs_receipt: { label: "Needs a receipt", tone: "waiting" },
  matched: { label: "Matched", tone: "done" },
  waiting: { label: "In review", tone: "waiting" },
  refund: { label: "Refund", tone: "unset" },
};

export function chargePill(charge: Pick<ChargeRow, "state" | "canReview">): { label: string; tone: StatusMeaning } {
  return charge.state === "waiting" && charge.canReview ? { label: "Waiting on you", tone: "waiting" } : CHARGE_PILL[charge.state];
}

export function CardsTab({
  viewer,
  categories,
  tab,
  fileableCards,
  params,
  patchParams,
  onOpenExpense,
}: {
  viewer: ViewerSummary;
  categories: CategoryOption[];
  tab: CardsTabData;
  fileableCards: CardOption[];
  params: URLSearchParams;
  patchParams: (changes: Record<string, string | null>) => void;
  onOpenExpense: (id: string) => void;
}) {
  const { panel } = useOsChrome();
  const dialog = useDialog();
  const toast = useToast();
  const [cardModal, setCardModal] = useState<{ card: CardOption | null } | null>(null);
  const [categoryModal, setCategoryModal] = useState<{ category: CategoryOption | null } | null>(null);
  const [filing, setFiling] = useState<ChargeRow | null>(null);
  const [summary, setSummary] = useState<{ cardId: string; summary: ImportSummaryView } | null>(null);
  const importingTo = useRef("");
  const [lastArchive, setLastArchive] = useState<string | null>(null);

  const actions = useExpenseActions(async (intent, result) => {
    if (result.ok) {
      if (intent === "card-save") setCardModal(null);
      if (intent === "category-save") setCategoryModal(null);
      if (intent === "import-statement" && result.summary) setSummary({ cardId: importingTo.current, summary: result.summary });
      if (intent === "undo-statement") setSummary(null);
      if (intent === "create-no-receipt" && result.expenseId) {
        setFiling(null);
        onOpenExpense(result.expenseId);
        return;
      }
      if (result.message) toast.success(result.message);
      return;
    }
    if (intent === "card-archive" && result.needsConfirm && lastArchive) {
      const yes = await dialog.confirm({
        title: `Archive ${tab.cards.find((c) => c.id === lastArchive)?.nickname ?? "this card"}?`,
        description: `${result.needsConfirm.submittedCount} expense${result.needsConfirm.submittedCount === 1 ? " is" : "s are"} waiting on review. They will go to staff instead of the card owner.`,
        confirmLabel: "Archive",
        tone: "destructive",
      });
      if (yes) actions.submit("card-archive", { id: lastArchive, confirm: "1" });
    }
  });

  const selected = tab.cards.find((c) => c.id === tab.selectedCardId) ?? null;
  const canFileOnSelected = Boolean(selected && fileableCards.some((c) => c.id === selected.id));
  const inCardModal = actions.pendingIntent === "card-save" || actions.error;
  const formError = actions.error;

  const undoUpload = async (batch: LastBatch) => {
    const yes = await dialog.confirm({
      title: `Undo the last upload to ${selected?.nickname ?? "this card"}?`,
      description: `Removes the ${batch.count} ${batch.count === 1 ? "charge" : "charges"} it added. Expenses they matched go back to Not on the statement yet.`,
      confirmLabel: "Undo",
      tone: "destructive",
    });
    if (yes && selected) actions.submit("undo-statement", { cardId: selected.id, batchId: batch.id });
  };

  const archiveCategory = async (c: CategoryOption) => {
    const yes = await dialog.confirm({
      title: `Archive ${c.label}?`,
      description: "People can't pick it on new expenses, and it can't be brought back.",
      confirmLabel: "Archive",
      tone: "destructive",
    });
    if (yes) actions.submit("category-archive", { id: c.id });
  };

  const archive = (id: string) => {
    setLastArchive(id);
    actions.submit("card-archive", { id });
  };

  return (
    <div className="flex flex-col gap-5">
      {tab.cards.length === 0 ? (
        <NoCardsState onAdd={viewer.isCore ? () => setCardModal({ card: null }) : undefined} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            ariaLabel="Card"
            value={tab.selectedCardId ?? ""}
            onChange={(v) => patchParams({ card: v, charges: null })}
            options={tab.cards.map((c) => ({ value: c.id, label: `${cardLabel(c)}${c.archived ? " (archived)" : ""}` }))}
          />
          {selected && <span className="text-sm text-muted-foreground">Owner: {selected.ownerName}</span>}
          {viewer.isCore && (
            <span className="ml-auto flex gap-2">
              {selected && !selected.archived && (
                <>
                  <Button variant="secondary" onClick={() => setCardModal({ card: selected })}>Edit card</Button>
                  <Button variant="ghost" onClick={() => archive(selected.id)}>Archive card</Button>
                </>
              )}
              <Button onClick={() => setCardModal({ card: null })}>
                <Plus className="size-icon" aria-hidden /> New card
              </Button>
            </span>
          )}
        </div>
      )}

      {selected && (
        <StatementUpload
          key={selected.id}
          cardId={selected.id}
          busy={actions.pendingIntent === "import-statement"}
          error={actions.error && !cardModal && !categoryModal ? actions.error : null}
          summary={summary?.cardId === selected.id ? summary.summary : null}
          lastBatch={tab.lastBatch}
          onUndo={undoUpload}
          onImport={(fields) => {
            setSummary(null);
            importingTo.current = selected.id;
            actions.submit("import-statement", fields);
          }}
        />
      )}

      {selected && (
        <section className="flex flex-col gap-3" aria-label="Charges">
          <SectionHeading title="Charges" />
          <FilterBar
            columns={[
              choiceFilter({
                key: "status",
                label: "Status",
                icon: ListChecks,
                value: tab.chargeFilter === "all" ? null : tab.chargeFilter,
                options: [
                  { value: "needs", label: "Needs a receipt" },
                  { value: "waiting", label: "In review" },
                  { value: "matched", label: "Matched" },
                ],
                onChange: (next) => patchParams({ charges: next }),
              }),
            ]}
          />
          {tab.charges.length === 0 && tab.chargeFilter !== "all" ? (
            <NoResults title="No charges match" onClear={() => patchParams({ charges: null })} />
          ) : tab.charges.length === 0 ? (
            <NoChargesState />
          ) : (
            <ul className={cn(panel, "flex flex-col divide-y divide-border px-2")}>
              {tab.charges.map((c) => (
                <ChargeItem
                  key={c.id}
                  charge={c}
                  candidates={tab.candidates}
                  holders={tab.holders}
                  canFile={canFileOnSelected}
                  busy={actions.busy}
                  onAsk={(userId) => actions.submit("request-receipt", { chargeId: c.id, ...(userId ? { userId } : {}) })}
                  onFile={() => setFiling(c)}
                  onMatch={(expenseId) => actions.submit("match-charge", { expenseId, chargeId: c.id })}
                  onUnmatch={() => c.expenseId && actions.submit("unmatch-charge", { expenseId: c.expenseId })}
                  onOpen={() => c.expenseId && onOpenExpense(c.expenseId)}
                />
              ))}
            </ul>
          )}
          {!cardModal && !categoryModal && actions.error && (
            <p role="alert" className="text-sm text-destructive">
              {actions.error}
            </p>
          )}
        </section>
      )}

      {selected && tab.candidates.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Not on the statement yet">
          <SectionHeading
            title="Not on the statement yet"
            count={tab.candidates.length}
            info="Reviewed expenses on this card with no matching charge. Most show up on the next statement."
          />
          <ul className={cn(panel, "flex flex-col divide-y divide-border px-2")}>
            {tab.candidates.map((e) => (
              <PendingExpenseItem
                key={e.id}
                expense={e}
                charges={tab.openCharges}
                busy={actions.busy}
                onOpen={() => onOpenExpense(e.id)}
                onMatch={(chargeId) => actions.submit("match-charge", { expenseId: e.id, chargeId })}
              />
            ))}
          </ul>
        </section>
      )}

      {viewer.isCore && (
        <section className="flex flex-col gap-2" aria-label="Categories">
          <SectionHeading
            title="Categories"
            actions={
              <Button variant="secondary" size="sm" onClick={() => setCategoryModal({ category: null })}>
                <Plus className="size-icon-sm" aria-hidden /> New category
              </Button>
            }
          />
          <ul className={cn(panel, "flex flex-col divide-y divide-border px-5 py-1")}>
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
                  <span className="truncate text-foreground sm:flex-1">{c.label}</span>
                  {c.chartString && <span className="break-all font-mono text-xs text-muted-foreground">{c.chartString}</span>}
                </span>
                {c.archived ? (
                  <StatusTag word="Archived" />
                ) : (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setCategoryModal({ category: c })}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => void archiveCategory(c)}>Archive</Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {cardModal && (
        <CardFormModal
          key={cardModal.card?.id ?? "new"}
          open
          card={cardModal.card}
          staff={tab.staff}
          members={tab.members}
          groups={tab.groups}
          categories={categories}
          busy={actions.busy}
          error={inCardModal ? formError : null}
          onClose={() => setCardModal(null)}
          onSave={(fields) => actions.submit("card-save", fields)}
        />
      )}
      {categoryModal && (
        <CategoryFormModal
          key={categoryModal.category?.id ?? "new"}
          open
          category={categoryModal.category}
          busy={actions.busy}
          error={formError}
          onClose={() => setCategoryModal(null)}
          onSave={(fields) => actions.submit("category-save", fields)}
        />
      )}
      {filing && selected && (
        <Modal open onClose={() => setFiling(null)} labelledBy="file-no-receipt-title" containerClassName={modalCardClass("large")}>
          <ModalHeader titleId="file-no-receipt-title" title="File without receipt" onClose={() => setFiling(null)} />
          <NoReceiptForm
            charge={{ id: filing.id, cardId: selected.id, cardNickname: selected.nickname, cardLast4: selected.last4, merchant: filing.merchant, postedAt: filing.postedAt, amountCents: filing.amountCents }}
            cards={fileableCards}
            categories={categories}
            busy={actions.busy}
            error={formError}
            onCancel={() => setFiling(null)}
            onFiles={() => setFiling(null)}
            onSubmit={(fields) => actions.submit("create-no-receipt", fields)}
          />
        </Modal>
      )}
    </div>
  );
}

function ChargeItem({
  charge,
  candidates,
  holders,
  canFile,
  busy,
  onAsk,
  onFile,
  onMatch,
  onUnmatch,
  onOpen,
}: {
  charge: ChargeRow;
  candidates: ExpenseRow[];
  holders: PersonRow[];
  canFile: boolean;
  busy: boolean;
  onAsk: (userId: string | null) => void;
  onFile: () => void;
  onMatch: (expenseId: string) => void;
  onUnmatch: () => void;
  onOpen: () => void;
}) {
  const pill = chargePill(charge);
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-mono text-sm text-foreground">{charge.merchant}</span>
        <span className="truncate text-xs text-muted-foreground">
          {formatDay(charge.postedAt)}
          {charge.filedBy ? `, filed by ${charge.filedBy}` : ""}
        </span>
      </span>
      {charge.state === "needs_receipt" && (
        <span className="flex items-center gap-2">
          <AskForReceipt charge={charge} holders={holders} busy={busy} onSend={onAsk} />
          {canFile && <Button size="sm" variant="ghost" onClick={onFile}>File without receipt</Button>}
          {candidates.length > 0 && (
            <Select
              ariaLabel={`Match ${charge.merchant} to an expense`}
              value=""
              placeholder="Match to expense"
              onChange={(id) => id && onMatch(id)}
              options={candidates.map((e) => ({
                value: e.id,
                label: `${e.merchant ?? "Expense"} · ${e.totalCents === null ? "" : formatCents(e.totalCents)}`,
              }))}
            />
          )}
        </span>
      )}
      {(charge.state === "matched" || charge.state === "waiting") && (
        <span className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onOpen}>Open</Button>
          {charge.state === "matched" && <Button size="sm" variant="ghost" disabled={busy} onClick={onUnmatch}>Unmatch</Button>}
        </span>
      )}
      <Pill dot={pill.tone}>{pill.label}</Pill>
      <span className="w-20 shrink-0 text-right text-sm font-medium tabular-nums text-foreground">{formatCents(charge.amountCents)}</span>
    </li>
  );
}

function PendingExpenseItem({
  expense,
  charges,
  busy,
  onOpen,
  onMatch,
}: {
  expense: ExpenseRow;
  charges: ChargeRow[];
  busy: boolean;
  onOpen: () => void;
  onMatch: (chargeId: string) => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-3">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col text-left">
        <span className="truncate font-mono text-sm text-foreground">{expense.merchant ?? "Expense"}</span>
        <span className="truncate text-xs text-muted-foreground">
          {[expense.purpose, `filed by ${expense.submitterName}`].filter(Boolean).join(" · ")}
          {expense.purchasedAt ? ` · ${formatDay(expense.purchasedAt)}` : ""}
        </span>
      </button>
      {charges.length > 0 && (
        <Select
          ariaLabel={`Match ${expense.merchant ?? "expense"} to a charge`}
          value=""
          placeholder="Match to charge"
          disabled={busy}
          onChange={(id) => id && onMatch(id)}
          options={charges.map((c) => ({ value: c.id, label: `${c.merchant} · ${formatCents(c.amountCents)} · ${formatDay(c.postedAt)}` }))}
        />
      )}
      <Pill dot="done">Reviewed</Pill>
      <span className="w-20 shrink-0 text-right text-sm font-medium tabular-nums text-foreground">
        {expense.totalCents === null ? "" : formatCents(expense.totalCents)}
      </span>
    </li>
  );
}

export function NoCardsState({ onAdd }: { onAdd?: () => void }) {
  return (
    <EmptyState
      art="card-plus"
      title="No cards yet"
      actions={
        onAdd && (
          <Button onClick={onAdd}>
            <Plus className="size-icon" aria-hidden /> New card
          </Button>
        )
      }
    >
      Staff cards added here get their statements and charges matched to receipts.
    </EmptyState>
  );
}

export function NoChargesState() {
  return (
    <EmptyState art="statement-upload" title="No charges on this card yet">
      Charges from an uploaded statement show up here, matched to receipts where they can be.
    </EmptyState>
  );
}
