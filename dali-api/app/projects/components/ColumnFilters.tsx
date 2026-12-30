import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useCallback, useMemo, useState, type ReactNode } from "react";

import type { LucideIcon } from "lucide-react";
import { FilterBar, filterCountText, type FilterBarColumn, type FilterSearch } from "~/components/FilterBar";
import { MultiSelectList, type MultiSelectOption } from "~/components/ui/floating";
import {
  applicableFilters,
  cellValues,
  clearFilterColumn,
  columnResponses,
  filterValues,
  hasFilterParams,
  matchesFilters,
  readFilterParams,
  toggleFilterValue,
  writeFilterParams,
  type ColumnFilter,
  type FilterCells,
} from "../lib/submission-filters";

export type FilterColumn = {
  key: string;
  label: string;
  icon?: LucideIcon;
  /** Clear leaves it alone (a term). */
  scope?: boolean;
  required?: boolean;
  /** Picked somewhere else on the page: it still counts here, but gets no filter of its own. */
  hidden?: boolean;
  // Option order when alphabetical is wrong for the column (terms, newest first).
  order?: readonly string[];
  // Display text for an option; the value itself is what rows are matched on.
  optionLabel?: (value: string) => string;
  /** A picture for an option, where the thing it names has one elsewhere. */
  optionIcon?: (value: string) => ReactNode;
  // Values an old link may still carry, by what they are called now.
  renamed?: Readonly<Record<string, string>>;
  // Leave off the per-option row counts when the values scope the data (a term) rather than tag rows.
  hideCounts?: boolean;
  // A picker of its own (a date range) in place of the value list. It reads and writes the column's values.
  renderCustomPicker?: (ctx: { values: string[]; setValues: (next: string[]) => void }) => ReactNode;
};

// Filter state for a board plus the row predicate to hand useFilteredList
// (put `active` in its `deps`). With inUrl the filters live in `f.*` search
// params, so the view survives reload and the back button; `initial` applies
// while the URL says nothing about filters.
export function useColumnFilters(
  columns: Pick<FilterColumn, "key" | "renamed">[],
  initial: ColumnFilter[] = [],
  { inUrl = false }: { inUrl?: boolean } = {},
) {
  const [localFilters, setLocalFilters] = useState<ColumnFilter[]>(initial);
  const [searchParams, setSearchParams] = useQueuedSearchParams();
  const urlFilters = useMemo(() => {
    if (!hasFilterParams(searchParams)) return null;
    return readFilterParams(searchParams).map((f) => {
      const renamed = columns.find((c) => c.key === f.columnKey)?.renamed;
      return renamed ? { ...f, values: [...new Set(f.values.map((v) => renamed[v] ?? v))] } : f;
    });
  }, [searchParams, columns]);
  const filters = inUrl ? (urlFilters ?? initial) : localFilters;
  const hasDefaults = initial.length > 0;
  const setFilters = useCallback(
    (next: ColumnFilter[]) => {
      if (!inUrl) return setLocalFilters(next);
      setSearchParams((prev) => writeFilterParams(prev, next, { markEmpty: hasDefaults }), {
        replace: true,
        preventScrollReset: true,
      });
    },
    [inUrl, hasDefaults, setSearchParams],
  );
  const active = useMemo(
    () => applicableFilters(filters, columns.map((c) => c.key)),
    [filters, columns],
  );
  const predicate = (row: { cells: FilterCells }) => matchesFilters(row.cells, active);
  return { filters, setFilters, active, predicate };
}

export function ColumnFilters({
  columns,
  rows,
  filters,
  onChange,
  shownCount,
  noun = ["row", "rows"],
  showCount = true,
  count,
  search,
  lead,
  end,
  extraColumns = [],
}: {
  columns: FilterColumn[];
  // Unfiltered rows: the value picker offers every response in the column.
  rows: readonly { cells: FilterCells }[];
  filters: ColumnFilter[];
  onChange: (next: ColumnFilter[]) => void;
  // Rows left after search and every filter on the board.
  shownCount: number;
  // What a row is called in the count. Defaults to "row"/"rows".
  noun?: [singular: string, plural: string];
  // Hide the count when the filters scope something other than the rows shown.
  showCount?: boolean;
  // Replaces the "N of M" line, for a page that says more.
  count?: ReactNode;
  search?: FilterSearch;
  lead?: ReactNode;
  end?: ReactNode;
  /** Filters the parent holds outside `filters`. */
  extraColumns?: FilterBarColumn[];
}) {
  const columnKeys = columns.map((c) => c.key);

  // How many rows an option would show, given every other column's filter.
  const countFor = (key: string, option: string) => {
    const others = applicableFilters(filters, columnKeys).filter((f) => f.columnKey !== key);
    return rows.filter(
      (r) => matchesFilters(r.cells, others) && cellValues(r.cells[key]).includes(option),
    ).length;
  };

  const barColumns: FilterBarColumn[] = columns.filter((c) => !c.hidden).map((col) => {
    const selected = filterValues(filters, col.key);
    const labels = selected.map(col.optionLabel ?? ((v) => v));
    const onClear = () => onChange(clearFilterColumn(filters, col.key));
    return {
      key: col.key,
      label: col.label,
      icon: col.icon,
      scope: col.scope,
      required: col.required,
      count: selected.length,
      summary: labels.length <= 2 ? labels.join(", ") : `${labels[0]} +${labels.length - 1}`,
      detail: labels.join(", "),
      onClear,
      renderPicker: ({ autoFocus }) =>
        col.renderCustomPicker ? (
          col.renderCustomPicker({
            values: selected,
            setValues: (next) =>
              onChange([...filters.filter((f) => f.columnKey !== col.key), ...(next.length ? [{ columnKey: col.key, values: next }] : [])]),
          })
        ) : (
        <MultiSelectList
          values={selected}
          options={valueOptions(col, columnResponses(rows, col.key, col.order), countFor)}
          onToggle={(v) => onChange(toggleFilterValue(filters, col.key, v))}
          onClear={onClear}
          clearLabel={`Clear ${col.label.toLowerCase()}`}
          ariaLabel={col.label}
          searchPlaceholder={`Search ${col.label.toLowerCase()}`}
          autoFocus={autoFocus}
        />
        ),
    };
  });

  return (
    <FilterBar
      columns={[...extraColumns, ...barColumns]}
      lead={lead}
      onClearAll={() => {
        onChange(filters.filter((f) => columns.find((c) => c.key === f.columnKey)?.scope));
        for (const c of extraColumns) if (c.count > 0 && !c.scope) c.onClear();
      }}
      search={search}
      count={showCount ? (count ?? filterCountText(shownCount, rows.length, noun)) : undefined}
      end={end}
    />
  );
}

function valueOptions(
  column: FilterColumn,
  options: string[],
  countFor: (key: string, option: string) => number,
): MultiSelectOption[] {
  const labelOf = column.optionLabel ?? ((v: string) => v);
  return options.map((opt) => ({
    value: opt,
    label: labelOf(opt),
    icon: column.optionIcon?.(opt),
    trailing: column.hideCounts ? undefined : (
      <span className="ml-auto pl-2 text-xs tabular-nums text-os-muted">{countFor(column.key, opt)}</span>
    ),
  }));
}
