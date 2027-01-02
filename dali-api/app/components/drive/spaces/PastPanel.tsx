import { PageTitle } from "~/components/PageTitle";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useMemo } from "react";
import { CalendarDays, FolderKanban, Lock, User } from "lucide-react";
import { ColumnFilters, useColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import { groupPastByTerm, pastMembersLabel, pastRowLine, type PastSpace } from "~/drive/lib/space-ui";
import { driveSpaceIcon } from "~/components/drive/filter-icons";
import { SpaceTile } from "./SpaceTile";
import { useFetchedJson } from "./use-fetched-json";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";

const MINE = "Mine";
const OTHERS = "Others";

const PAST_COLUMNS: FilterColumn[] = [
  { key: "term", label: "Term", icon: CalendarDays },
  { key: "kind", label: "Kind", icon: FolderKanban, optionIcon: (v) => driveSpaceIcon(v === "Projects" ? "projects" : "education") },
  { key: "membership", label: "Membership", icon: User, order: [MINE, OTHERS] },
];

/** Ended projects and courses, grouped by the term they ended in. Everything in them opens read-only. */
export function PastPanel({ onOpenSpace }: { onOpenSpace: (space: PastSpace) => void }) {
  const fetched = useFetchedJson<{ spaces: PastSpace[] }>("/api/drive/past");
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const all = fetched.status === "ready" ? fetched.data.spaces : [];
  const rows = useMemo(
    () =>
      all.map((space) => ({
        space,
        cells: {
          term: space.endedTerm ?? undefined,
          kind: space.kind === "project" ? "Projects" : "Courses",
          membership: space.mine ? MINE : OTHERS,
        },
      })),
    [all],
  );
  const columnFilters = useColumnFilters(PAST_COLUMNS, [], { inUrl: true });
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => columnFilters.predicate(r) && (!q || r.space.name.toLowerCase().includes(q))).map((r) => r.space);
  }, [rows, columnFilters.active, query]);
  const groups = useMemo(() => groupPastByTerm(filtered), [filtered]);
  return (
    <div data-testid="drive-past" className="flex min-w-0 flex-1 flex-col gap-5">
      <div>
        <PageTitle hidden>Past</PageTitle>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">
          Spaces from projects and courses that have ended. You can open, search and copy anything here, but nothing can be edited.
        </p>
      </div>
      <div data-testid="past-filters">
        <ColumnFilters
          search={{ value: query, onChange: setQuery, placeholder: "Search past spaces" }}
          columns={PAST_COLUMNS}
          rows={rows}
          filters={columnFilters.filters}
          onChange={columnFilters.setFilters}
          shownCount={filtered.length}
          noun={["space", "spaces"]}
        />
      </div>
      {fetched.status === "error" && <p className="text-sm text-muted-foreground">Couldn't load past spaces.</p>}
      {fetched.status === "ready" && all.length === 0 && (
        <EmptyState art="folder-upload" title="No past spaces yet">
          Projects and courses you were part of show up here once they end.
        </EmptyState>
      )}
      {all.length > 0 && groups.length === 0 && (
        <NoResults
          title="No past spaces match"
          onClear={() => {
            setQuery("");
            columnFilters.setFilters([]);
          }}
        />
      )}
      {groups.map((group) => (
        <section key={group.term ?? "none"} data-testid={`past-group-${group.term ?? "none"}`} className="flex flex-col">
          <h2 className="flex items-baseline gap-2 pb-1 text-sm font-semibold text-foreground">
            {group.term ? `Ended ${group.term}` : "Ended earlier"}
            <span className="text-xs font-normal text-muted-foreground">
              {group.spaces.length} {group.spaces.length === 1 ? "space" : "spaces"}
            </span>
          </h2>
          <ul className="flex flex-col divide-y divide-border border border-border bg-card rounded-xl">
            {group.spaces.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  data-testid={`past-space-${s.id}`}
                  onClick={() => onOpenSpace(s)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-os-hover"
                >
                  <SpaceTile id={s.id} name={s.name} iconEmoji={s.iconEmoji} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{s.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{pastRowLine(s)}</span>
                  </span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground md:block">{pastMembersLabel(s)}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="size-icon-sm" />
                    Read-only
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
