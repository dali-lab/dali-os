import { useDialogDirty } from "~/components/Modal";
import { Notice } from "~/components/ui/Notice";
import { useState } from "react";
import { AlertTriangle, Check as CheckIcon } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { FormField } from "~/components/ui/FormField";
import { Field } from "~/components/ui/modal-fields";
import { Pill } from "~/components/ui/Pill";
import { Segmented } from "~/components/ui/Segmented";
import { useDialog } from "~/components/ui/dialog";
import { PersonPicker } from "~/components/ui/PersonPicker";
import { Select } from "~/components/ui/floating";
import { formatCents } from "../lib/money";
import {
  OWN,
  buildPatch,
  cardChoice,
  formBlockers,
  initialForm,
  permissionsFor,
  showsAttendees,
  type CardForm,
} from "./card-form";
import { cardLabel, formatDay, statusPill } from "./format";
import { AddReceiptTile } from "./AddReceiptTile";
import { ReceiptPreview } from "./ReceiptPreview";
import type { CardOption, CategoryOption, ExpenseView, FilingOptions, ViewerSummary } from "./types";
import type { ExpenseActions } from "./useExpenseActions";

export function ExpenseCard({
  expense,
  viewer,
  cards,
  categories,
  actions,
  filing = { people: [], projects: [] },
  onClose,
  onNext,
}: {
  expense: ExpenseView;
  viewer: ViewerSummary;
  cards: CardOption[];
  categories: CategoryOption[];
  actions: ExpenseActions;
  filing?: FilingOptions;
  onClose: () => void;
  onNext?: () => void;
}) {
  const dialog = useDialog();
  const perms = permissionsFor(expense, viewer);
  const [form, setForm] = useState<CardForm>(() => initialForm(expense));
  const [attempted, setAttempted] = useState(false);
  const set = <K extends keyof CardForm>(key: K, value: CardForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const mode = perms.canEdit ? "edit" : "coding";
  const codingEditable = perms.canEdit || perms.canDecide;
  const patch = buildPatch(form, expense, mode);
  const dirty = Object.keys(patch).length > 0;
  useDialogDirty(dirty);
  const blockers = formBlockers(form, expense);
  const pill = statusPill(expense);
  const busy = actions.busy;

  const cardOptions = cards.filter((c) => !c.archived || cardChoice(c.id) === form.paidWith);
  const choices = [
    ...cardOptions.map((c) => ({ value: cardChoice(c.id), label: cardLabel(c) })),
    { value: OWN, label: "Personal card" },
  ];
  const chosenCard = cards.find((c) => cardChoice(c.id) === form.paidWith);
  const projectOptions = [
    { value: "", label: "No project" },
    ...filing.projects.map((p) => ({ value: p.id, label: p.name })),
    ...(form.projectId && !filing.projects.some((p) => p.id === form.projectId)
      ? [{ value: form.projectId, label: expense.projectName ?? "Current project" }]
      : []),
  ];
  const category = categories.find((c) => c.id === form.categoryId);

  const send = (intent: string, extra: Record<string, string> = {}) =>
    actions.submit(intent, { id: expense.id, ...(dirty && codingEditable ? { patch: JSON.stringify(patch) } : {}), ...extra });

  const submit = () => {
    setAttempted(true);
    if (blockers.length === 0) send("submit", expense.status === "RETURNED" ? { resubmit: "1" } : {});
  };

  const returnWithNote = async () => {
    const note = await dialog.prompt({
      title: "Return with a note",
      description: `${expense.submitterName} gets this note and can fix the expense and resubmit it.`,
      label: "Note",
      multiline: true,
      confirmLabel: "Return",
      validate: (v) => (v.trim() ? null : "Add a note."),
    });
    if (note) send("decide", { decision: "return", note });
  };

  const remove = async () => {
    const yes = await dialog.confirm({
      title: expense.status === "DRAFT" ? "Delete this draft?" : "Delete this expense?",
      description: "Its receipts are deleted too.",
      confirmLabel: expense.status === "DRAFT" ? "Delete draft" : "Delete expense",
      tone: "destructive",
    });
    if (yes) actions.submit("delete", { id: expense.id });
  };

  const addTile = perms.canEdit ? (
    <AddReceiptTile disabled={busy} onKeys={(keys) => actions.submit("add-receipts", { id: expense.id, keys: JSON.stringify(keys) })} />
  ) : undefined;

  const footerNote = expense.status === "RETURNED" && expense.approverName
    ? `Goes back to ${expense.approverName}.`
    : expense.paidWith === "STAFF_CARD"
    ? chosenCard
      ? chosenCard.ownerId === viewer.userId
        ? "Goes to staff for review, since this is your card."
        : `Goes to ${chosenCard.ownerName}, who owns this card.`
      : "Goes to the card owner or staff."
    : "Goes to staff for approval.";

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-label="Receipts" className="flex flex-col gap-3">
        {expense.noReceipt ? (
          <div className="flex flex-col gap-3 rounded-os-card bg-popover p-5 border border-border">
            <Pill dot="waiting">No receipt</Pill>
            {expense.charge && (
              <div className="flex flex-col gap-0.5">
                <p className="font-mono text-sm text-foreground">{expense.charge.merchant}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDay(expense.charge.postedAt)} · {formatCents(expense.charge.amountCents)}
                </p>
              </div>
            )}
            {addTile}
          </div>
        ) : (
          <ReceiptPreview receipts={expense.receipts} addSlot={addTile} />
        )}
      </section>

      <section aria-label="Details" className="os-form flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Pill dot={pill.tone}>{pill.label}</Pill>
          {expense.noReceipt && <Pill dot="waiting">No receipt</Pill>}
          {!perms.isFiler && <span className="text-xs text-muted-foreground">Filed by {expense.submitterName}</span>}
        </div>

        {expense.status === "RETURNED" && expense.decisionNote && (
          <Notice tone="danger" role="status">
            Returned{expense.approverName ? ` by ${expense.approverName}` : ""}: {expense.decisionNote}
          </Notice>
        )}
        {expense.status === "SUBMITTED" && expense.decisionNote && !perms.isFiler && (
          <p role="status" className="rounded-lg bg-popover px-3 py-2 text-sm text-foreground border border-border">
            <span className="text-muted-foreground">Resubmitted after this note: </span>
            {expense.decisionNote}
          </p>
        )}
        {expense.noReceipt && (
          perms.canEdit ? (
            <FormField label="Why is there no receipt?" multiline rows={2} value={form.reason} onChange={(v) => set("reason", v)} />
          ) : (
            <p className="text-sm text-foreground">
              <span className="text-muted-foreground">Why no receipt: </span>
              {expense.noReceiptReason}
            </p>
          )
        )}
        {expense.extractionError && !expense.noReceipt && (
          <p className="text-sm text-muted-foreground">The details couldn't be read from the receipts. Fill them in by hand.</p>
        )}

        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <FormField
            label="Merchant"
            value={form.merchant}
            onChange={(v) => set("merchant", v)}
            disabled={!perms.canEdit}
            invalid={expense.uncertain.includes("merchant") && form.merchant === (expense.merchant ?? "")}
          />
          <FormField
            label="Amount"
            value={form.amount}
            onChange={(v) => set("amount", v)}
            disabled={!perms.canEdit}
            invalid={expense.uncertain.includes("total") && form.amount === initialForm(expense).amount}
          />
        </div>
        <Field label="Date">
          <DateField mode="date" ariaLabel="Date" value={form.date} onChange={(v) => set("date", v)} disabled={!perms.canEdit} />
        </Field>

        {expense.lineItems.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Items</p>
            <ul className="text-sm text-foreground">
              {expense.lineItems.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{l.qty && l.qty > 1 ? `${l.qty} × ` : ""}{l.description}</span>
                  {l.amountCents !== null && <span className="tabular-nums">{formatCents(l.amountCents)}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <FormField label="Purpose" multiline rows={2} value={form.purpose} onChange={(v) => set("purpose", v)} disabled={!codingEditable} />

        <Field label="Category">
          <Select
            ariaLabel="Category"
            value={form.categoryId}
            onChange={(v) => set("categoryId", v)}
            disabled={!codingEditable}
            placeholder="Pick a category"
            options={categories.filter((c) => !c.archived || c.id === form.categoryId).map((c) => ({ value: c.id, label: c.label }))}
          />
        </Field>
        {category && expense.suggestion?.categoryId === category.id && (
          <p className="-mt-2 text-xs text-muted-foreground">{expense.suggestion.reason}</p>
        )}

        {showsAttendees(expense, form) &&
          (perms.canEdit ? (
            <Field label="Who was there">
              <PersonPicker
                mode="multi"
                ariaLabel="Who was there"
                people={filing.people}
                values={form.attendeeIds}
                onChange={(ids) => set("attendeeIds", ids)}
                placeholder="Add the people who were there"
              />
            </Field>
          ) : (
            expense.attendeeNames.length > 0 && (
              <p className="text-sm text-foreground">
                <span className="text-muted-foreground">Who was there: </span>
                {expense.attendeeNames.join(", ")}
              </p>
            )
          ))}

        {perms.canEdit ? (
          <Field label="Project" hint="Optional. Counts toward the project in the budget.">
            <Select
              ariaLabel="Project"
              value={form.projectId}
              onChange={(v) => set("projectId", v)}
              placeholder="No project"
              options={projectOptions}
            />
          </Field>
        ) : (
          expense.projectName && (
            <p className="text-sm text-foreground">
              <span className="text-muted-foreground">Project: </span>
              {expense.projectName}
            </p>
          )
        )}

        <div className="flex flex-col gap-1.5">
          <span className="os-field-label">Paid with</span>
          {perms.canEdit ? (
            choices.length <= 3 ? (
              <Segmented ariaLabel="Paid with" value={form.paidWith} onChange={(v) => set("paidWith", v)} options={choices} />
            ) : (
              <Select ariaLabel="Paid with" value={form.paidWith} onChange={(v) => set("paidWith", v)} options={choices} placeholder="Choose how it was paid" />
            )
          ) : (
            <p className="text-sm text-foreground">{choices.find((c) => c.value === form.paidWith)?.label ?? expense.cardLabel ?? "Not chosen"}</p>
          )}
        </div>

        {expense.status === "APPROVED" && expense.paidWith === "STAFF_CARD" && (
          <p className="text-sm text-muted-foreground">
            {expense.charge
              ? `Matched to ${expense.charge.merchant}, ${formatCents(expense.charge.amountCents)} on ${formatDay(expense.charge.postedAt)}.`
              : "Not on the statement yet."}
          </p>
        )}

        {expense.checks.length > 0 && (
          <ul aria-label="Checks" className="flex flex-col gap-1">
            {expense.checks.map((c) => (
              <li key={c.code} className="flex items-start gap-2 text-sm text-foreground">
                {c.level === "ok" ? (
                  <CheckIcon className="mt-0.5 size-icon shrink-0 text-os-green" aria-hidden />
                ) : (
                  <AlertTriangle className="mt-0.5 size-icon shrink-0 text-os-amber" aria-hidden />
                )}
                {c.message}
              </li>
            ))}
          </ul>
        )}

        {perms.canEdit && attempted && blockers.length > 0 && (
          <ul role="alert" aria-label="Before you submit" className="flex flex-col gap-1 rounded-lg bg-os-amber/10 px-3 py-2 text-sm text-foreground">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
        {actions.error && (
          <p role="alert" className="text-sm text-destructive">
            {actions.error}
          </p>
        )}

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          {perms.canEdit && <p className="text-xs text-muted-foreground">{footerNote}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {perms.canDelete && (
              <Button variant="ghost" onClick={remove} disabled={busy} className="mr-auto">
                {expense.status === "DRAFT" ? "Delete draft" : "Delete expense"}
              </Button>
            )}
            {perms.canEdit && (
              <>
                <Button variant="ghost" onClick={onClose}>Cancel</Button>
                <Button variant="secondary" disabled={busy || !dirty} onClick={() => send("save")}>Save</Button>
                <Button disabled={busy} onClick={submit}>{expense.status === "RETURNED" ? "Resubmit" : "Submit"}</Button>
              </>
            )}
            {perms.canWithdraw && (
              <Button variant="secondary" disabled={busy} onClick={() => actions.submit("withdraw", { id: expense.id })}>
                Withdraw
              </Button>
            )}
            {perms.canDecide && (
              <>
                <Button variant="secondary" disabled={busy} onClick={returnWithNote}>Return with note</Button>
                <Button disabled={busy} onClick={() => send("decide", { decision: "approve" })}>
                  {expense.paidWith === "STAFF_CARD" ? "Mark reviewed" : "Approve"}
                </Button>
              </>
            )}
            {perms.canMarkPaid && (
              <Button disabled={busy} onClick={() => actions.submit("mark-paid", { id: expense.id })}>
                {perms.isFiler ? "Got paid" : "Mark paid"}
              </Button>
            )}
            {perms.canUnmatch && (
              <Button variant="ghost" disabled={busy} onClick={() => actions.submit("unmatch-charge", { expenseId: expense.id })}>
                Unmatch
              </Button>
            )}
            {onNext && !perms.canDecide && <Button onClick={onNext}>Next expense</Button>}
            {!perms.canEdit && !perms.canDecide && !onNext && <Button variant="ghost" onClick={onClose}>Close</Button>}
          </div>
        </div>
      </section>
    </div>
  );
}
