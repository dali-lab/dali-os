import { FileText, Receipt } from "lucide-react";
import type { ReactNode } from "react";
import { Pill } from "~/components/ui/Pill";
import { LINKED_ROW_CLASS, RowLink } from "~/components/ui/RowLink";
import { ROW_CLASS, Table } from "~/components/ui/Table";
import { cn } from "~/lib/cn";
import { formatCents } from "../lib/money";
import { formatDay, statusPill } from "./format";
import type { ExpenseRow } from "./types";

const amount = (r: ExpenseRow) => (r.totalCents === null ? "" : formatCents(r.totalCents));
const paidWith = (r: ExpenseRow) => r.cardLabel ?? (r.paidWith === "OWN_CARD" ? "Personal card" : "");

function Tile({ row }: { row: ExpenseRow }) {
  const Icon = row.noReceipt ? FileText : Receipt;
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-os-well text-muted-foreground">
      <Icon className="size-icon" aria-hidden />
    </span>
  );
}

function Tags({ row }: { row: ExpenseRow }) {
  const pill = statusPill(row);
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Pill dot={pill.tone}>{pill.label}</Pill>
      {row.noReceipt && <Pill dot="waiting">No receipt</Pill>}
    </span>
  );
}

/** Expenses in columns. On a phone the status and the date sit under the name. */
export function ExpenseTable({
  rows,
  onOpen,
  showFiler = false,
  empty,
}: {
  rows: ExpenseRow[];
  onOpen: (id: string) => void;
  showFiler?: boolean;
  empty: ReactNode;
}) {
  if (rows.length === 0) return <>{empty}</>;
  const wide = "hidden text-muted-foreground lg:table-cell";
  return (
    <Table>
      <thead>
        <tr>
          <th>Expense</th>
          {showFiler && <th className="hidden md:table-cell">Filed by</th>}
          <th className={wide}>Category</th>
          <th className={wide}>Paid with</th>
          <th className="hidden md:table-cell">Status</th>
          <th className="hidden md:table-cell">Bought</th>
          <th className="text-right">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const line = [r.purpose, r.resubmitted && "Resubmitted"].filter(Boolean).join(", ");
          return (
            <tr key={r.id} className={LINKED_ROW_CLASS}>
              <td className="w-full min-w-44 max-w-0">
                <RowLink onClick={() => onOpen(r.id)} className="w-full">
                  <Tile row={r} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{r.merchant ?? "Untitled expense"}</span>
                    {line && <span className="block truncate text-xs text-muted-foreground">{line}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground md:hidden">
                      <Tags row={r} />
                      {showFiler && r.submitterName}
                      <span>{formatDay(r.purchasedAt)}</span>
                    </span>
                  </span>
                </RowLink>
              </td>
              {showFiler && <td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{r.submitterName}</td>}
              <td className={cn(wide, "whitespace-nowrap")}>{r.categoryLabel ?? "No category"}</td>
              <td className={cn(wide, "whitespace-nowrap")}>{paidWith(r)}</td>
              <td className="hidden md:table-cell">
                <Tags row={r} />
              </td>
              <td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{formatDay(r.purchasedAt)}</td>
              <td className="whitespace-nowrap text-right font-semibold">{amount(r)}</td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

/** The queue beside the expense being reviewed, too narrow for columns. */
export function ExpenseQueue({
  rows,
  onOpen,
  selectedId,
  empty,
}: {
  rows: ExpenseRow[];
  onOpen: (id: string) => void;
  selectedId?: string | null;
  empty: ReactNode;
}) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <ul>
      {rows.map((r) => {
        const selected = selectedId === r.id;
        return (
          <li key={r.id} className="border-b border-border last:border-b-0">
            <button
              type="button"
              onClick={() => onOpen(r.id)}
              aria-current={selected}
              className={cn(ROW_CLASS, "flex w-full items-center gap-3 py-2.5", selected && "bg-os-hover")}
            >
              <Tile row={r} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex gap-3 font-semibold text-foreground">
                  <span className="min-w-0 flex-1 truncate">{r.merchant ?? "Untitled expense"}</span>
                  <span className="shrink-0 tabular-nums">{amount(r)}</span>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {[r.submitterName, formatDay(r.purchasedAt), r.resubmitted && "Resubmitted", r.noReceipt && "No receipt"].filter(Boolean).join(", ")}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
