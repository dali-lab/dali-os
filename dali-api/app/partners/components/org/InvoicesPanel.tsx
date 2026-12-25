import { formatDateShort } from "~/lib/display";
import { useEffect, useState } from "react";
import { Form, useFetcher } from "react-router";
import { Plus } from "lucide-react";
import { Select } from "~/components/ui/floating";
import { Button, buttonClasses } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { useOsChrome } from "~/components/os-chrome";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { StatusMark } from "~/components/ui/Pill";
import type { StatusMeaning } from "~/lib/status-meaning";
import { formatUsd } from "~/lib/money";
import type { PartnerInvoiceStatus } from "~/generated/prisma/enums";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";

const STATUS_OPTIONS: { value: PartnerInvoiceStatus; label: string }[] = [
  { value: "Draft", label: "Draft" },
  { value: "Issued", label: "Unpaid" },
  { value: "Paid", label: "Paid" },
  { value: "Void", label: "Void" },
];

const INVOICE_MEANING: Record<PartnerInvoiceStatus, StatusMeaning> = {
  Draft: "unset",
  Issued: "waiting",
  Paid: "done",
  Void: "stopped",
};

export interface InvoiceRow {
  id: string;
  amountCents: number;
  status: PartnerInvoiceStatus;
  issuedAt: string | Date | null;
  dueAt: string | Date | null;
  paidAt: string | Date | null;
  reference: string | null;
  note: string | null;
}

function dateStr(value: string | Date | null): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : formatDateShort(d);
}

function InvoiceStatusSelect({
  invoiceId,
  status,
}: {
  invoiceId: string;
  status: PartnerInvoiceStatus;
}) {
  const fetcher = useFetcher<{ error?: string }>();
  const toast = useToast();
  const error = fetcher.data?.error;
  useEffect(() => {
    if (error) toast.error(error);
  }, [error, toast]);
  return (
    <Select
      name="status"
      value={status}
      ariaLabel="Invoice status"
      options={STATUS_OPTIONS}
      onChange={(value) =>
        fetcher.submit({ intent: "invoice-status", invoiceId, status: value }, { method: "post" })
      }
      buttonClassName="inline-flex items-center gap-1 text-xs text-foreground" bare
    />
  );
}

export function InvoicesPanel({
  orgId: _orgId,
  invoices,
  canEdit,
}: {
  orgId: string;
  invoices: InvoiceRow[];
  canEdit: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const os = useOsChrome();

  return (
    <section className={os.sectionShell}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={os.sectionTitle}>Invoices</h2>
        {canEdit && !adding && (
          <button type="button" onClick={() => setAdding(true)} className={buttonClasses("secondary", "sm")}>
            <Plus className="size-icon-sm" aria-hidden />
            Add invoice
          </button>
        )}
      </div>

      <div className="rounded-os-card bg-card px-5 border border-border">
        {adding && canEdit && (
          <Form
            method="post"
            onSubmit={() => setAdding(false)}
            className={cn(os.formClass, "flex flex-col gap-3 border-b border-border py-4")}
          >
            <input type="hidden" name="intent" value="invoice-save" />
            <div className="grid grid-cols-2 gap-3">
              <label className={os.fieldLabel}>
                <span>Amount *</span>
                <TextInput
                  type="number"
                  name="amount"
                  min="0"
                  step="0.01"
                  required
                  placeholder="0.00"
                />
              </label>
              <label className={os.fieldLabel}>
                <span>Reference</span>
                <TextInput name="reference" type="text" placeholder="INV-001" />
              </label>
              <label className={os.fieldLabel}>
                <span>Issued</span>
                <DateField mode="date" name="issuedAt" ariaLabel="Issued date" />
              </label>
              <label className={os.fieldLabel}>
                <span>Due</span>
                <DateField mode="date" name="dueAt" ariaLabel="Due date" />
              </label>
            </div>
            <label className={os.fieldLabel}>
              <span>Note</span>
              <TextArea resize="none" name="note" rows={2} placeholder="Internal note…" />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="primary">
                Save invoice
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </Form>
        )}

        {invoices.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">No invoices yet.</p>
        ) : (
          <ul>
            {invoices.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-wrap items-center gap-3 border-b border-border py-3 last:border-0"
              >
                <span className="text-sm font-medium text-foreground">
                  {formatUsd(inv.amountCents / 100)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-os-tag py-0.5 pl-2.5 pr-1.5 text-xs text-foreground">
                  <StatusMark meaning={INVOICE_MEANING[inv.status]} />
                  {canEdit ? (
                    <InvoiceStatusSelect invoiceId={inv.id} status={inv.status} />
                  ) : (
                    <span className="pr-1">{STATUS_OPTIONS.find((o) => o.value === inv.status)?.label}</span>
                  )}
                </span>
                {inv.reference && <span className="text-xs text-muted-foreground">{inv.reference}</span>}
                {inv.note && <span className="text-xs italic text-muted-foreground">{inv.note}</span>}
                <span className="ml-auto text-xs text-muted-foreground">
                  {inv.dueAt
                    ? `Due ${dateStr(inv.dueAt)}`
                    : inv.issuedAt
                      ? `Issued ${dateStr(inv.issuedAt)}`
                      : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
