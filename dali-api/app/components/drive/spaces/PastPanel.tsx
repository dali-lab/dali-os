import { useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { Select } from "~/components/ui/floating";
import { SearchInput } from "~/components/ui/SearchInput";
import { filterPillClass } from "~/components/ui/floating/styles";
import { cn } from "~/lib/cn";
import { filterPast, groupPastByTerm, NO_PAST_FILTERS, pastMembersLabel, pastRowLine, type PastFilters, type PastSpace } from "~/drive/lib/space-ui";
import { SpaceTile } from "./SpaceTile";
import { useFetchedJson } from "./use-fetched-json";

const KIND_OPTIONS = [
  { value: "all", label: "Projects and courses" },
  { value: "project", label: "Projects" },
  { value: "course", label: "Courses" },
];
const MINE_OPTIONS = [
  { value: "all", label: "Everyone's" },
  { value: "mine", label: "Only mine" },
];

/** Ended projects and courses, grouped by the term they ended in. Everything in them opens read-only. */
export function PastPanel({ onOpenSpace }: { onOpenSpace: (space: PastSpace) => void }) {
  const fetched = useFetchedJson<{ spaces: PastSpace[] }>("/api/drive/past");
  const [filters, setFilters] = useState<PastFilters>(NO_PAST_FILTERS);
  const [query, setQuery] = useState("");
  const all = fetched.status === "ready" ? fetched.data.spaces : [];
  const terms = useMemo(
    () => [...new Map(all.filter((s) => s.endedTerm).map((s) => [s.endedTerm!, s.endedSortKey])).entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t),
    [all],
  );
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupPastByTerm(filterPast(all, filters).filter((s) => !q || s.name.toLowerCase().includes(q)));
  }, [all, filters, query]);
  const pill = cn(filterPillClass(), "w-48");
  return (
    <div data-testid="drive-past" className="flex min-w-0 flex-1 flex-col gap-5">
      <div>
        <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground">Past</h1>
        <p className="mt-1 max-w-xl text-[13px] text-muted-foreground">
          Spaces from projects and courses that have ended. You can open, search and copy anything here, but nothing can be edited.
        </p>
      </div>
      <SearchInput
        data-testid="past-search"
        aria-label="Search past spaces"
        placeholder="Search past spaces"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="flex flex-wrap gap-2" data-testid="past-filters">
        <Select
          value={filters.term}
          onChange={(term) => setFilters((f) => ({ ...f, term }))}
          options={[{ value: "all", label: "All terms" }, ...terms.map((t) => ({ value: t, label: t }))]}
          ariaLabel="Filter by term"
          buttonClassName={pill}
        />
        <Select
          value={filters.kind}
          onChange={(kind) => setFilters((f) => ({ ...f, kind: kind as PastFilters["kind"] }))}
          options={KIND_OPTIONS}
          ariaLabel="Filter by kind"
          buttonClassName={pill}
        />
        <Select
          value={filters.onlyMine ? "mine" : "all"}
          onChange={(v) => setFilters((f) => ({ ...f, onlyMine: v === "mine" }))}
          options={MINE_OPTIONS}
          ariaLabel="Filter by membership"
          buttonClassName={pill}
        />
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
          <ul className="flex flex-col divide-y divide-border/50 rounded-xl border border-border bg-card">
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
