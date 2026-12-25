import { useMemo, type ReactNode } from "react";
import { CalendarDays, FolderKanban, Layers } from "lucide-react";
import { choiceFilter, filterCountText, type FilterSearch } from "~/components/FilterBar";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import { ALL_TERMS, termFilterOrder, type TermOption } from "~/lib/terms.shared";
import type { ColumnFilter } from "~/projects/lib/submission-filters";

type Domain = { id: string; name: string };

export function staffingFilterState(domainId: string, termId: string): ColumnFilter[] {
  return [
    ...(domainId ? [{ columnKey: "domain", values: [domainId] }] : []),
    ...(termId && termId !== ALL_TERMS ? [{ columnKey: "term", values: [termId] }] : []),
  ];
}

/** One value per column: the newest pick wins, and an emptied column falls back to `fallback`. */
export function pickedValue(next: readonly string[], current: string, fallback: string): string {
  if (next.length === 0) return fallback;
  return next.find((v) => v !== current) ?? next[0];
}

/** Domain and term filters for the Staffing board, in the same builder the other boards use. */
export function StaffingFilters({
  domains,
  domainId,
  onDomainChange,
  terms,
  termId,
  onTermChange,
  search,
  shown,
  total,
  project,
  end,
}: {
  domains: Domain[];
  domainId: string;
  onDomainChange: (id: string) => void;
  terms: TermOption[];
  termId: string;
  onTermChange: (id: string) => void;
  search: FilterSearch;
  shown: number;
  total: number;
  /** Set while the board shows one project only. */
  project: { name: string; onClear: () => void } | null;
  end?: ReactNode;
}) {
  const domainLabels = useMemo(() => new Map(domains.map((d) => [d.id, d.name])), [domains]);
  const termLabels = useMemo(() => new Map(termFilterOrder(terms, { includeAll: false }).map((o) => [o.value, o.label])), [terms]);
  const columns = useMemo<FilterColumn[]>(
    () => [
      { key: "domain", label: "Domain", icon: Layers, hideCounts: true, order: domains.map((d) => d.id), optionLabel: (v) => domainLabels.get(v) ?? v },
      { key: "term", label: "Term", scope: true, required: true, icon: CalendarDays, hideCounts: true, order: [...termLabels.keys()], optionLabel: (v) => termLabels.get(v) ?? v },
    ],
    [domains, domainLabels, termLabels],
  );
  return (
    <ColumnFilters
      columns={columns}
      rows={[]}
      search={search}
      extraColumns={
        project
          ? [choiceFilter({ key: "project", label: "Project", icon: FolderKanban, value: "only", options: [{ value: "only", label: project.name }], onChange: project.onClear })]
          : []
      }
      end={
        <>
          <p className="text-xs text-os-muted" aria-live="polite">
            {filterCountText(shown, total, ["person", "people"])}
          </p>
          {end}
        </>
      }
      filters={staffingFilterState(domainId, termId)}
      onChange={(next) => {
        const values = (key: string) => next.find((f) => f.columnKey === key)?.values ?? [];
        const domain = pickedValue(values("domain"), domainId, "");
        if (domain !== domainId) onDomainChange(domain);
        const term = pickedValue(values("term"), termId, termId);
        if (term !== termId) onTermChange(term);
      }}
      shownCount={0}
      showCount={false}
    />
  );
}
