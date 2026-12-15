import { useMemo, useState } from "react";
import { CalendarDays, FolderKanban, Lock, User } from "lucide-react";
import { SearchInput } from "~/components/ui/SearchInput";
import { ColumnFilters, useColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import { groupPastByTerm, pastMembersLabel, pastRowLine, type PastSpace } from "~/drive/lib/space-ui";
import { SpaceTile } from "./SpaceTile";
import { useFetchedJson } from "./use-fetched-json";

const MINE = "Mine";
const OTHERS = "Others";

const PAST_COLUMNS: FilterColumn[] = [
  { key: "term", label: "Term", icon: CalendarDays },
  { key: "kind", label: "Kind", icon: FolderKanban },
  { key: "membership", label: "Membership", icon: User, order: [MINE, OTHERS] },
];

/** Ended projects and courses, grouped by the term they ended in. Everything in them opens read-only. */
export function PastPanel({ onOpenSpace }: { onOpenSpace: (space: PastSpace) => void }) {
  const fetched = useFetchedJson<{ spaces: PastSpace[] }>("/api/drive/past");
    const [query, setQuery] = useState("");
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
  const columnFilters = useColumnFilters(PAST_COLUMNS);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => columnFilters.predicate(r) && (!q || r.space.name.toLowerCase().includes(q))).map((r) => r.space);
  }, [rows, columnFilters.active, query]);
  const groups = useMemo(() => groupPastByTerm(filtered), [filtered]);
  return (
    <div data-testid="drive-past" className="flex min-w-0 flex-1 flex-col gap-5">
      <div>
        <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground">Past</h1>
        <p className="mt-1 max-w-xl text-[13px] text-muted-foreground">
          Spaces from projects and courses that have ended. You can open, search and copy anything here, but nothing can be edited.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          data-testid="past-search"
          aria-label="Search past spaces"
          placeholder="Search past spaces"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          containerClassName="min-w-[260px] max-w-[420px] flex-1"
        />
        <div data-testid="past-filters" className="min-w-[220px] flex-1">
          <ColumnFilters
            columns={PAST_COLUMNS}
            rows={rows}
            filters={columnFilters.filters}
            onChange={columnFilters.setFilters}
            shownCount={filtered.length}
            noun={["space", "spaces"]}
          />
        </div>
      </div>
      {fetched.status === "error" && <p className="text-[13px] text-muted-foreground">Couldn't load past spaces.</p>}
      {fetched.status === "ready" && groups.length === 0 && <p className="text-[13px] text-muted-foreground">No past spaces match.</p>}
      {groups.map((group) => (
        <section key={group.term ?? "none"} data-testid={`past-group-${group.term ?? "none"}`} className="flex flex-col">
          <h2 className="flex items-baseline gap-2 pb-1 text-sm font-semibold text-foreground">
            {group.term ? `Ended ${group.term}` : "Ended earlier"}
            <span className="text-xs font-normal text-muted-foreground">
              {group.spaces.length} {group.spaces.length === 1 ? "space" : "spaces"}
            </span>
          </h2>
          <ul className="flex flex-col divide-y divide-border/50 os-glass os-glass-gloss rounded-xl">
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
                    <span className="block truncate text-[13px] font-medium text-foreground">{s.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{pastRowLine(s)}</span>
                  </span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground md:block">{pastMembersLabel(s)}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="h-3 w-3" />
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
