import { useMemo, type ReactNode } from "react";
import { CalendarDays, Layers, Tag as TagIcon } from "lucide-react";
import { ALL_TERMS, termFilterOrder, type TermOption } from "~/lib/terms.shared";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import type { DriveItem } from "~/drive/lib/drive.server";
import { listedUnderFilter, matchesTypeFilter, type DriveTypeFilter } from "~/components/drive/type-filter";

export type FilterTag = { id: string; label: string; color: string | null };

export type TypeOption<T extends DriveTypeFilter> = { value: T; label: string; icon?: ReactNode };

export function driveFilterState<T extends DriveTypeFilter>(typeValue: T, tagIds: readonly string[], termId: string = ALL_TERMS): ColumnFilter[] {
  return [
    ...(termId === ALL_TERMS ? [] : [{ columnKey: "term", values: [termId] }]),
    ...(typeValue === "all" ? [] : [{ columnKey: "type", values: [typeValue] }]),
    ...(tagIds.length > 0 ? [{ columnKey: "tag", values: [...tagIds] }] : []),
  ];
}

/** The type filter holds one value; when the picker adds a second, the newest wins. */
export function pickedType<T extends DriveTypeFilter>(next: readonly string[], current: T): T | "all" {
  if (next.length === 0) return "all";
  return (next.find((v) => v !== current) ?? next[0]) as T;
}

/** The term filter holds one term; the newest pick wins, and clearing it shows every term. */
export function pickedTerm(next: readonly string[], current: string): string {
  if (next.length === 0) return ALL_TERMS;
  return next.find((v) => v !== current) ?? next[0];
}

/** Type and tag filters for a Drive listing, as the same filter builder the Projects page uses. */
export function DriveFilters<T extends DriveTypeFilter>({
  items,
  typeOptions,
  typeValue,
  onTypeChange,
  tags = [],
  itemTagIds = {},
  selectedTagIds,
  onTagsChange,
  terms = [],
  selectedTerm = ALL_TERMS,
  onTermChange,
}: {
  items: DriveItem[];
  typeOptions: TypeOption<Exclude<T, "all">>[];
  typeValue: T;
  onTypeChange: (next: T) => void;
  tags?: FilterTag[];
  itemTagIds?: Record<string, string[]>;
  selectedTagIds?: Set<string>;
  onTagsChange?: (next: string[]) => void;
  terms?: TermOption[];
  selectedTerm?: string;
  onTermChange?: (next: string) => void;
}) {
  const typeLabels = useMemo(() => new Map(typeOptions.map((o) => [o.value as string, o.label])), [typeOptions]);
  const tagLabels = useMemo(() => new Map(tags.map((t) => [t.id, t.label])), [tags]);
  const termLabels = useMemo(() => new Map(termFilterOrder(terms, { includeAll: false }).map((o) => [o.value, o.label])), [terms]);
  const columns = useMemo<FilterColumn[]>(
    () => [
      ...(terms.length > 0 && onTermChange
        ? [{ key: "term", label: "Term", scope: true, icon: CalendarDays, hideCounts: true, order: [...termLabels.keys()], optionLabel: (v: string) => termLabels.get(v) ?? v }]
        : []),
      { key: "type", label: "Type", icon: Layers, order: typeOptions.map((o) => o.value), optionLabel: (v) => typeLabels.get(v) ?? v },
      ...(tags.length > 0 ? [{ key: "tag", label: "Tags", icon: TagIcon, order: tags.map((t) => t.id), optionLabel: (v: string) => tagLabels.get(v) ?? v }] : []),
    ],
    [typeOptions, typeLabels, tags.length, tagLabels, terms.length, onTermChange, termLabels],
  );
  const rows = useMemo(
    () =>
      items
        .filter((item) => item.type !== "folder")
        .map((item) => ({
          item,
          cells: {
            type: typeOptions.map((o) => o.value as DriveTypeFilter).filter((v) => matchesTypeFilter(item, v)),
            tag: itemTagIds[item.id] ?? [],
          },
        })),
    [items, typeOptions, itemTagIds],
  );
  const tagIds = [...(selectedTagIds ?? [])];
  const shownCount = items.filter(
    (item) => listedUnderFilter(item, typeValue) && (tagIds.length === 0 || (itemTagIds[item.id] ?? []).some((id) => tagIds.includes(id))),
  ).filter((item) => item.type !== "folder").length;

  return (
    <div data-testid="drive-filter" className="min-w-[220px] flex-1">
      <ColumnFilters
        columns={columns}
        rows={rows}
        filters={driveFilterState(typeValue, tagIds, selectedTerm)}
        onChange={(next) => {
          const values = (key: string) => next.find((f) => f.columnKey === key)?.values ?? [];
          const type = pickedType(values("type"), typeValue);
          if (type !== typeValue) onTypeChange(type as T);
          if (onTermChange) {
            const term = pickedTerm(values("term"), selectedTerm);
            if (term !== selectedTerm) onTermChange(term);
          }
          const nextTags = values("tag");
          if (onTagsChange && (nextTags.length !== tagIds.length || nextTags.some((id) => !tagIds.includes(id)))) onTagsChange(nextTags);
        }}
        shownCount={shownCount}
        noun={["item", "items"]}
      />
    </div>
  );
}
