import { useMemo, type ReactNode } from "react";
import { Layers, Tag as TagIcon } from "lucide-react";
import { ALL_TERMS, type TermOption } from "~/lib/terms.shared";
import { TermPicker } from "~/components/TermPicker";
import type { FilterSearch } from "~/components/FilterBar";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import type { DriveItem } from "~/drive/lib/drive.server";
import { listedUnderFilter, matchesTypeFilter, type DriveTypeFilter } from "~/components/drive/type-filter";

export type FilterTag = { id: string; label: string; color: string | null };

export type TypeOption<T extends DriveTypeFilter> = { value: T; label: string; icon?: ReactNode };

export function driveFilterState<T extends DriveTypeFilter>(typeValue: T, tagIds: readonly string[]): ColumnFilter[] {
  return [
    ...(typeValue === "all" ? [] : [{ columnKey: "type", values: [typeValue] }]),
    ...(tagIds.length > 0 ? [{ columnKey: "tag", values: [...tagIds] }] : []),
  ];
}

/** The type filter holds one value; when the picker adds a second, the newest wins. */
export function pickedType<T extends DriveTypeFilter>(next: readonly string[], current: T): T | "all" {
  if (next.length === 0) return "all";
  return (next.find((v) => v !== current) ?? next[0]) as T;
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
  search,
  end,
  showCount = true,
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
  search?: FilterSearch;
  /** After the count: the view switch and the New menu. */
  end?: ReactNode;
  showCount?: boolean;
}) {
  const typeLabels = useMemo(() => new Map(typeOptions.map((o) => [o.value as string, o.label])), [typeOptions]);
  const typeIcons = useMemo(() => new Map(typeOptions.map((o) => [o.value as string, o.icon])), [typeOptions]);
  const tagLabels = useMemo(() => new Map(tags.map((t) => [t.id, t.label])), [tags]);
  const columns = useMemo<FilterColumn[]>(
    () => [
      { key: "type", label: "Type", icon: Layers, order: typeOptions.map((o) => o.value), optionLabel: (v) => typeLabels.get(v) ?? v, optionIcon: (v) => typeIcons.get(v) },
      ...(tags.length > 0 ? [{ key: "tag", label: "Tags", icon: TagIcon, order: tags.map((t) => t.id), optionLabel: (v: string) => tagLabels.get(v) ?? v }] : []),
    ],
    [typeOptions, typeLabels, typeIcons, tags.length, tagLabels],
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
    <div data-testid="drive-filter" className="min-w-0">
      <ColumnFilters
        columns={columns}
        rows={rows}
        filters={driveFilterState(typeValue, tagIds)}
        onChange={(next) => {
          const values = (key: string) => next.find((f) => f.columnKey === key)?.values ?? [];
          const type = pickedType(values("type"), typeValue);
          if (type !== typeValue) onTypeChange(type as T);
          const nextTags = values("tag");
          if (onTagsChange && (nextTags.length !== tagIds.length || nextTags.some((id) => !tagIds.includes(id)))) onTagsChange(nextTags);
        }}
        lead={terms.length > 0 && onTermChange ? <TermPicker terms={terms} selected={selectedTerm} onChange={onTermChange} /> : undefined}
        search={search}
        end={end}
        showCount={showCount}
        shownCount={shownCount}
        noun={["item", "items"]}
      />
    </div>
  );
}
