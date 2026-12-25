import { formatDateShort } from "~/lib/display";
import { StatusCounts } from "~/components/StatusCounts";
import { TermPicker } from "~/components/TermPicker";
import { ALL_TERMS, type TermOption } from "~/lib/terms.shared";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useMemo } from "react";
import { Download } from "lucide-react";
import { CalendarRange, CreditCard, Flag, Tag } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import type { ExpenseStatusValue } from "../lib/status";
import { exportHref } from "./export-link";
import { statusPill } from "./format";
import type { CardOption, CategoryOption } from "./types";

const STATUS_ORDER = ["SUBMITTED", "RETURNED", "APPROVED", "PAID", "DRAFT"] as const satisfies readonly ExpenseStatusValue[];

const FLAGS = [
  { key: "noReceipt", label: "No receipt" },
  { key: "outstanding", label: "Not paid back" },
] as const;

const DAY_LABEL = (v: string) => {
  const [kind, day] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)];
  const text = formatDateShort(`${day}T00:00:00Z`, "UTC");
  return `${kind === "from" ? "From" : "To"} ${text}`;
};

const SINGLE_PARAMS = { card: "cardId", category: "categoryId" } as const;

export function expenseFilterState(params: URLSearchParams): ColumnFilter[] {
  const state: ColumnFilter[] = [];
  for (const [key, param] of Object.entries(SINGLE_PARAMS)) {
    const value = params.get(param);
    if (value) state.push({ columnKey: key, values: [value] });
  }
  const range = [...(params.get("from") ? [`from:${params.get("from")}`] : []), ...(params.get("to") ? [`to:${params.get("to")}`] : [])];
  if (range.length) state.push({ columnKey: "purchased", values: range });
  const flags = FLAGS.filter((f) => params.get(f.key) === "1").map((f) => f.key as string);
  if (flags.length) state.push({ columnKey: "flag", values: flags });
  return state;
}

/** Only the params the picker actually changed, so one pick never rewrites the others. */
export function expenseFilterChanges(next: readonly ColumnFilter[], params: URLSearchParams): Record<string, string | null> {
  const values = (key: string) => next.find((f) => f.columnKey === key)?.values ?? [];
  const changes: Record<string, string | null> = {};
  for (const [key, param] of Object.entries(SINGLE_PARAMS)) {
    const current = params.get(param) ?? "";
    const picked = values(key);
    const value = picked.length === 0 ? "" : (picked.find((v) => v !== current) ?? picked[0]);
    if (value !== current) changes[param] = value || null;
  }
  const range = values("purchased");
  for (const bound of ["from", "to"] as const) {
    const picked = range.find((v) => v.startsWith(`${bound}:`))?.slice(bound.length + 1) ?? "";
    if (picked !== (params.get(bound) ?? "")) changes[bound] = picked || null;
  }
  const flags = values("flag");
  for (const f of FLAGS) {
    const on = flags.includes(f.key);
    if (on !== (params.get(f.key) === "1")) changes[f.key] = on ? "1" : null;
  }
  return changes;
}

export function AllExpensesFilters({
  params,
  onChange,
  cards,
  categories,
  terms,
  counts,
}: {
  params: URLSearchParams;
  onChange: (changes: Record<string, string | null>) => void;
  cards: CardOption[];
  categories: CategoryOption[];
  terms: TermOption[];
  counts: Record<ExpenseStatusValue, number>;
}) {
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300, resets: "page" });
  const columns = useMemo<FilterColumn[]>(() => {
    const labels = (pairs: { id: string; label: string }[]) => new Map(pairs.map((p) => [p.id, p.label]));
    const cardLabels = labels(cards.map((c) => ({ id: c.id, label: `${c.nickname} ··${c.last4}` })));
    const categoryLabels = labels(categories.map((c) => ({ id: c.id, label: c.label })));
    const flagLabels = labels(FLAGS.map((f) => ({ id: f.key, label: f.label })));
    const column = (key: string, label: string, icon: FilterColumn["icon"], map: Map<string, string>): FilterColumn => ({
      key,
      label,
      icon,
      hideCounts: true,
      order: [...map.keys()],
      optionLabel: (v) => map.get(v) ?? v,
    });
    return [
      ...(cards.length > 0 ? [column("card", "Card", CreditCard, cardLabels)] : []),
      ...(categories.length > 0 ? [column("category", "Category", Tag, categoryLabels)] : []),
      {
        key: "purchased",
        label: "Purchased",
        icon: CalendarRange,
        hideCounts: true,
        optionLabel: DAY_LABEL,
        renderCustomPicker: ({ values, setValues }) => {
          const get = (bound: "from" | "to") => values.find((v) => v.startsWith(`${bound}:`))?.slice(bound.length + 1) ?? "";
          const set = (bound: "from" | "to", day: string) => {
            const next = [...(bound === "from" ? [day && `from:${day}`] : [get("from") && `from:${get("from")}`]), ...(bound === "to" ? [day && `to:${day}`] : [get("to") && `to:${get("to")}`])];
            setValues(next.filter(Boolean) as string[]);
          };
          return (
            <div className="flex w-64 flex-col gap-2 p-1">
              <DateField mode="date" ariaLabel="Purchased from" value={get("from")} onChange={(v) => set("from", v)} placeholder="From" />
              <DateField mode="date" ariaLabel="Purchased to" value={get("to")} onChange={(v) => set("to", v)} placeholder="To" />
            </div>
          );
        },
      },
      column("flag", "Needs attention", Flag, flagLabels),
    ];
  }, [cards, categories]);
  const filters = useMemo(() => expenseFilterState(params), [params]);
  return (
    <div className="flex flex-col gap-3">
      <ColumnFilters
        lead={
          <TermPicker
            terms={terms}
            selected={params.get("termId") ?? ALL_TERMS}
            onChange={(v) => onChange({ termId: v === ALL_TERMS ? null : v })}
          />
        }
        search={{ value: query, onChange: setQuery, placeholder: "Search expenses" }}
        columns={columns}
        rows={[]}
        filters={filters}
        onChange={(next) => {
          const changes = expenseFilterChanges(next, params);
          if (Object.keys(changes).length > 0) onChange(changes);
        }}
        shownCount={0}
        showCount={false}
        end={
          <>
            <a className={buttonClasses("secondary")} href={exportHref("csv", "all", params)}>
              <Download className="size-icon-sm" aria-hidden /> Export CSV
            </a>
            <a className={buttonClasses("secondary")} href={exportHref("pdf", "all", params)}>
              <Download className="size-icon-sm" aria-hidden /> Receipts PDF
            </a>
          </>
        }
      />
      <StatusCounts
        counts={STATUS_ORDER.map((value) => {
          const { label, tone } = statusPill({ status: value, paidWith: null });
          return { value: value as string, label, dot: tone, count: counts[value] };
        })}
        value={params.get("status")}
        onChange={(status) => onChange({ status })}
      />
    </div>
  );
}
