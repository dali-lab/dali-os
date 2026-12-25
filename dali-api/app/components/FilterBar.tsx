import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ListFilter, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { MultiSelectList, Popover, type MultiSelectOption, type SelectOption } from "~/components/ui/floating";
import { OS_PANEL_CLASS, OS_MENU_ITEM_CLASS } from "~/components/ui/floating/styles";
import { SearchInput } from "~/components/ui/SearchInput";
import { cn } from "~/lib/cn";

export type FilterBarColumn = {
  key: string;
  label: string;
  icon?: LucideIcon;
  /** Muted text before the label in the column menu, e.g. a question number. */
  prefix?: string;
  /** Values (or one, for a free-form filter) applied to this column; 0 when unfiltered. */
  count: number;
  /** What the pill shows after the label. */
  summary: string;
  /** Full text for the pill's accessible name when `summary` abbreviates. */
  detail?: string;
  /** Header text beside the picker; defaults to "N selected". */
  status?: string;
  /** Removes this column's filter. */
  onClear: () => void;
  /** Says which data the page is about (a term), so Clear leaves it alone. */
  scope?: boolean;
  /** The page always has one, so its chip has nothing to remove. */
  required?: boolean;
  /** The picker body, shown in the menu's second stage and in the pill's popover. */
  renderPicker: (opts: { autoFocus: boolean }) => ReactNode;
};

export type FilterSearch = { value: string; onChange: (value: string) => void; placeholder: string; label?: string };

type ChoiceOption<T extends string> = SelectOption<T> & { count?: number };

const toListOptions = <T extends string>(options: readonly ChoiceOption<T>[]): MultiSelectOption<T>[] =>
  options.map(({ count, ...option }) => ({
    ...option,
    trailing:
      count === undefined ? undefined : (
        <span className="ml-auto pl-2 text-xs tabular-nums text-os-muted">{count}</span>
      ),
  }));

/** A filter that holds one value, or none. */
export function choiceFilter<T extends string>({
  value,
  options,
  onChange,
  ...column
}: Pick<FilterBarColumn, "key" | "label" | "icon" | "scope" | "required"> & {
  value: T | null;
  options: readonly ChoiceOption<T>[];
  onChange: (next: T | null) => void;
}): FilterBarColumn {
  return {
    ...column,
    count: value === null ? 0 : 1,
    summary: options.find((o) => o.value === value)?.label ?? value ?? "",
    onClear: () => onChange(null),
    renderPicker: ({ autoFocus }) => (
      <MultiSelectList
        values={value === null ? [] : [value]}
        options={toListOptions(options)}
        onToggle={(v) => onChange(v === value ? null : v)}
        ariaLabel={column.label}
        searchPlaceholder={`Search ${column.label.toLowerCase()}`}
        autoFocus={autoFocus}
      />
    ),
  };
}

export function listFilter<T extends string>({
  values,
  options,
  onChange,
  ...column
}: Pick<FilterBarColumn, "key" | "label" | "icon" | "scope" | "required"> & {
  values: readonly T[];
  options: readonly ChoiceOption<T>[];
  onChange: (next: T[]) => void;
}): FilterBarColumn {
  const names = values.map((v) => options.find((o) => o.value === v)?.label ?? v);
  return {
    ...column,
    count: values.length,
    summary: names.length <= 2 ? names.join(", ") : `${names[0]} +${names.length - 1}`,
    detail: names.join(", "),
    onClear: () => onChange([]),
    renderPicker: ({ autoFocus }) => (
      <MultiSelectList
        values={[...values]}
        options={toListOptions(options)}
        onToggle={(v) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v])}
        onClear={() => onChange([])}
        clearLabel={`Clear ${column.label.toLowerCase()}`}
        ariaLabel={column.label}
        searchPlaceholder={`Search ${column.label.toLowerCase()}`}
        autoFocus={autoFocus}
      />
    ),
  };
}

const DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
const dayText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", DAY);

/** Between two days (YYYY-MM-DD), either of them open. */
export function dateRangeFilter({
  from,
  to,
  onChange,
  ...column
}: Pick<FilterBarColumn, "key" | "label" | "icon"> & {
  from: string;
  to: string;
  /** Gets only the day that changed, so a quick second pick keeps the first. */
  onChange: (next: { from?: string; to?: string }) => void;
}): FilterBarColumn {
  return {
    ...column,
    count: from || to ? 1 : 0,
    status: "1 applied",
    summary: from && to ? `${dayText(from)} to ${dayText(to)}` : from ? `From ${dayText(from)}` : to ? `Until ${dayText(to)}` : "",
    onClear: () => onChange({ from: "", to: "" }),
    renderPicker: () => (
      <div className="flex flex-col gap-2 p-1.5">
        <DateField mode="date" ariaLabel={`${column.label} from`} placeholder="From" value={from} onChange={(v) => onChange({ from: v })} />
        <DateField mode="date" ariaLabel={`${column.label} to`} placeholder="To" value={to} onChange={(v) => onChange({ to: v })} />
      </div>
    ),
  };
}

/** "18 applications", or "4 of 18 applications" when some are filtered out. */
export function filterCountText(shown: number, total: number, [one, many]: readonly [string, string]) {
  const number = shown === total ? `${total}` : `${shown} of ${total}`;
  return `${number} ${total === 1 ? one : many}`;
}

const PANEL_CLASS = cn(OS_PANEL_CLASS, "flex max-w-[22rem] flex-col");
const FOCUSABLE = "button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";

/** Two steps in one panel: which column, then its picker. */
function FilterPanel({ columns }: { columns: FilterBarColumn[] }) {
  const [stageKey, setStageKey] = useState<string | null>(null);
  const cameFrom = useRef<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const stage = columns.find((c) => c.key === stageKey) ?? null;

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    if (stageKey) {
      if (!el.contains(document.activeElement)) el.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    } else if (!cameFrom.current) {
      el.querySelector<HTMLElement>("[data-column]")?.focus({ preventScroll: true });
    } else {
      [...el.querySelectorAll<HTMLElement>("[data-column]")].find((row) => row.dataset.column === cameFrom.current)?.focus();
    }
    cameFrom.current = stageKey;
  }, [stageKey]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const rows = [...(body.current?.querySelectorAll<HTMLElement>("[data-column]") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "ArrowDown"
        ? (at + 1) % rows.length
        : e.key === "ArrowUp"
          ? (Math.max(at, 0) - 1 + rows.length) % rows.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? rows.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    rows[next].focus();
  };

  if (!stage) {
    return (
      <div ref={body} role="group" aria-label="Filter by" onKeyDown={onKeyDown} className="w-52">
        <p className="px-2.5 pb-1 pt-1 text-xs font-semibold text-os-muted">Filter by</p>
        {columns.map((col) => (
          <button
            key={col.key}
            type="button"
            data-column={col.key}
            onClick={() => setStageKey(col.key)}
            className={cn(OS_MENU_ITEM_CLASS, "text-foreground hover:bg-os-hover focus-visible:bg-os-hover focus-visible:outline-none")}
          >
            {col.icon && <col.icon className="size-icon shrink-0 text-muted-foreground" aria-hidden />}
            {col.prefix && <span className="shrink-0 text-xs text-os-muted">{col.prefix}</span>}
            <span className="truncate">{col.label}</span>
            <span className="ml-auto flex items-center gap-1.5">
              {!col.scope && col.count > 0 && <span className="text-xs font-semibold text-foreground">{col.count}</span>}
              <ChevronRight className="size-icon-sm text-os-muted" aria-hidden />
            </span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="w-60">
      <div className="flex items-center justify-between px-1.5 pb-1 pt-1">
        <span className="text-xs font-semibold text-os-muted">
          <button type="button" onClick={() => setStageKey(null)} className="mr-1 text-muted-foreground hover:text-foreground">
            Filters /
          </button>
          {stage.label}
        </span>
        {stage.count > 0 && (
          <span className="text-xs font-semibold text-foreground">{stage.status ?? `${stage.count} selected`}</span>
        )}
      </div>
      <div ref={body}>{stage.renderPicker({ autoFocus: true })}</div>
    </div>
  );
}

/** The row above a list: search, Filter and what it applies, then the count and `end`. */
export function FilterBar({
  columns,
  onClearAll,
  search,
  lead,
  count,
  end,
}: {
  columns: FilterBarColumn[];
  /** Defaults to clearing each column. */
  onClearAll?: () => void;
  search?: FilterSearch;
  /** Before the search: a switch or term picker that decides which list this is. */
  lead?: ReactNode;
  /** Right-aligned line from `filterCountText`. */
  count?: ReactNode;
  /** After the count: a list or board switch, exports, the page's action when it has no tabs. */
  end?: ReactNode;
}) {
  const active = columns.filter((c) => c.count > 0);
  const activeCount = active.reduce((n, c) => (c.scope ? n : n + c.count), 0);
  const clearable = active.some((c) => !c.scope) || !!search?.value;
  const clear = () => {
    if (onClearAll) onClearAll();
    else for (const c of active) if (!c.scope) c.onClear();
    if (search?.value) search.onChange("");
  };

  return (
    <div data-slot="filter-bar" className="flex min-w-0 flex-wrap items-center gap-2">
      {lead}
      {search && (
        <SearchInput
          value={search.value}
          onChange={(e) => search.onChange(e.target.value)}
          placeholder={search.placeholder}
          aria-label={search.label ?? search.placeholder}
          containerClassName="min-w-[160px] max-w-full flex-1 sm:shrink sm:grow-0 sm:basis-[280px]"
        />
      )}
      {columns.length > 0 && (
        <Popover
          ariaLabel="Filter"
          panelClassName={PANEL_CLASS}
          trigger={(open) => (
            <Button variant="secondary" className={open ? "bg-os-btn-hover" : undefined}>
              <ListFilter className="size-icon" aria-hidden />
              Filter
              {activeCount > 0 && (
                <span className="-mr-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-xs font-bold text-foreground">
                  {activeCount}
                </span>
              )}
            </Button>
          )}
        >
          <FilterPanel columns={columns} />
        </Popover>
      )}

      {active.map((col) => (
        <FilterChip key={col.key} column={col} />
      ))}
      {clearable && (
        <Button variant="ghost" onClick={clear}>
          Clear
        </Button>
      )}

      {(count != null || end) && (
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {count != null && (
            <p className="text-xs text-os-muted" aria-live="polite">
              {count}
            </p>
          )}
          {end}
        </div>
      )}
    </div>
  );
}

function FilterChip({ column }: { column: FilterBarColumn }) {
  return (
    <div className="flex h-control items-center overflow-hidden rounded-lg border border-os-container-hi text-sm transition-colors touch:h-[42px]">
      <span className="flex h-full items-center gap-1.5 pl-2.5 pr-2 text-muted-foreground">
        {column.icon && <column.icon className="size-icon-sm" aria-hidden />}
        {column.label}
      </span>
      <Popover
        panelClassName={cn(PANEL_CLASS, "w-64 pt-0")}
        trigger={(open) => (
          <button
            type="button"
            aria-label={`${column.label}: ${column.detail ?? column.summary}. Edit`}
            className="flex h-full max-w-[220px] items-center gap-1 border-l border-border px-2 font-semibold text-foreground transition-colors hover:bg-os-hover focus-visible:bg-os-hover focus-visible:outline-none"
          >
            <span className="truncate">{column.summary}</span>
            <ChevronDown
              className={cn("size-icon-sm shrink-0 text-os-muted transition-transform", open && "rotate-180")}
              aria-hidden
            />
          </button>
        )}
      >
        {column.renderPicker({ autoFocus: false })}
      </Popover>
      {!column.required && (
        <button
          type="button"
          onClick={column.onClear}
          aria-label={`Remove ${column.label} filter`}
          className="flex h-full w-7 items-center justify-center border-l border-border touch:w-[40px] text-os-muted transition-colors hover:bg-os-hover hover:text-foreground focus-visible:bg-os-hover focus-visible:outline-none"
        >
          <X className="size-icon-sm" aria-hidden />
        </button>
      )}
    </div>
  );
}
