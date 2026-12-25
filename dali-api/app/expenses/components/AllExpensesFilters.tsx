import { filterCountText } from "~/components/FilterBar";
import { useMemo } from "react";
import { Download } from "lucide-react";
import { CalendarDays, CalendarRange, CreditCard, Flag, ListChecks, Tag } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import type { ExpenseStatusValue } from "../lib/status";
import { exportHref } from "./export-link";
import type { CardOption, CategoryOption } from "./types";

const STATUSES: { value: ExpenseStatusValue; label: string }[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "SUBMITTED", label: "Waiting on approval" },
  { value: "RETURNED", label: "Returned" },
  { value: "APPROVED", label: "Approved" },
  { value: "PAID", label: "Paid" },
];

const FLAGS = [
  { key: "noReceipt", label: "No receipt" },
  { key: "outstanding", label: "Not paid back" },
] as const;

const DAY_LABEL = (v: string) => {
  const [kind, day] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)];
  const text = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `${kind === "from" ? "From" : "To"} ${text}`;
};

const SINGLE_PARAMS = { card: "cardId", category: "categoryId", term: "termId" } as const;

const csv = (raw: string | null) => (raw ?? "").split(",").filter(Boolean);

export function expenseFilterState(params: URLSearchParams): ColumnFilter[] {
  const state: ColumnFilter[] = [];
  const status = csv(params.get("status"));
  if (status.length) state.push({ columnKey: "status", values: status });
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
  const status = values("status");
  const currentStatus = csv(params.get("status"));
  if (status.length !== currentStatus.length || status.some((v) => !currentStatus.includes(v))) {
    changes.status = status.length ? status.join(",") : null;
  }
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
  total,
}: {
  params: URLSearchParams;
  onChange: (changes: Record<string, string | null>) => void;
  cards: CardOption[];
  categories: CategoryOption[];
  terms: { id: string; code: string }[];
  total: number;
}) {
  const columns = useMemo<FilterColumn[]>(() => {
    const labels = (pairs: { id: string; label: string }[]) => new Map(pairs.map((p) => [p.id, p.label]));
    const statusLabels = labels(STATUSES.map((s) => ({ id: s.value, label: s.label })));
    const cardLabels = labels(cards.map((c) => ({ id: c.id, label: `${c.nickname} ··${c.last4}` })));
    const categoryLabels = labels(categories.map((c) => ({ id: c.id, label: c.label })));
    const termLabels = labels(terms.map((t) => ({ id: t.id, label: t.code })));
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
      column("status", "Status", ListChecks, statusLabels),
      ...(cards.length > 0 ? [column("card", "Card", CreditCard, cardLabels)] : []),
      ...(categories.length > 0 ? [column("category", "Category", Tag, categoryLabels)] : []),
      ...(terms.length > 0 ? [{ ...column("term", "Term", CalendarDays, termLabels), scope: true }] : []),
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
  }, [cards, categories, terms]);
  const filters = useMemo(() => expenseFilterState(params), [params]);
  return (
    <ColumnFilters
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
          <p className="text-xs text-os-muted" aria-live="polite">
            {filterCountText(total, total, ["expense", "expenses"])}
          </p>
          <a className={buttonClasses("secondary")} href={exportHref("csv", "all", params)}>
            <Download className="size-icon-sm" aria-hidden /> Export CSV
          </a>
          <a className={buttonClasses("secondary")} href={exportHref("pdf", "all", params)}>
            <Download className="size-icon-sm" aria-hidden /> Receipts PDF
          </a>
        </>
      }
    />
  );
}
