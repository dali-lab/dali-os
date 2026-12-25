import { FileText, Receipt } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { formatCents } from "../lib/money";
import { formatDay, statusPill } from "./format";
import type { ExpenseRow } from "./types";

export function ExpenseList({
  rows,
  onOpen,
  selectedId,
  showFiler = false,
  empty,
}: {
  rows: ExpenseRow[];
  onOpen: (id: string) => void;
  selectedId?: string | null;
  showFiler?: boolean;
  empty: ReactNode;
}) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <ul className="@container flex flex-col divide-y divide-border">
      {rows.map((r) => {
        const pill = statusPill(r);
        return (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onOpen(r.id)}
              aria-current={selectedId === r.id}
              className={cn(
                "flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-os-well",
                selectedId === r.id && "bg-os-well",
              )}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-os-well text-muted-foreground">
                {r.noReceipt ? <FileText className="size-icon-lg" aria-hidden /> : <Receipt className="size-icon-lg" aria-hidden />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium text-foreground">{r.merchant ?? "Untitled expense"}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {[r.purpose, showFiler ? r.submitterName : null, r.resubmitted ? "Resubmitted" : null, formatDay(r.purchasedAt)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="hidden w-32 shrink-0 truncate text-xs text-muted-foreground @2xl:block">{r.categoryLabel ?? "No category"}</span>
              <span className="hidden w-36 shrink-0 truncate text-xs text-muted-foreground @3xl:block">{r.cardLabel ?? (r.paidWith === "OWN_CARD" ? "Personal card" : "")}</span>
              {r.noReceipt && <Pill dot="waiting">No receipt</Pill>}
              <Pill dot={pill.tone}>{pill.label}</Pill>
              <span className="w-20 shrink-0 text-right text-sm font-medium tabular-nums text-foreground">
                {r.totalCents === null ? "" : formatCents(r.totalCents)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
