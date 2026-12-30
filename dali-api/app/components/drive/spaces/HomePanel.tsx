import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { CoverCard } from "~/components/ui/CoverCard";
import { PageTitle } from "~/components/PageTitle";
import { SectionHeading } from "~/components/SectionHeading";
import { Card } from "~/components/ui/Card";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Skeleton, SkeletonRows } from "~/components/ui/Skeleton";
import { ROWS_CLASS } from "~/components/ui/Table";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Clock, Layers, Shapes, User, type LucideIcon } from "lucide-react";
import { choiceFilter, FilterBar } from "~/components/FilterBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { relativeTime } from "~/lib/relative-time";
import {
  hasHomeFilter,
  HOME_MIN_QUERY,
  meetingWhen,
  NO_HOME_FILTERS,
  type HomeData,
  type HomeItem,
  type HomeMeeting,
  type HomeSearchRow,
  type HomeSearchFilters,
  type SpaceLink,
} from "~/drive/lib/space-ui";
import { homeItemIcon } from "~/components/drive/item-icons";
import { RecentPreview } from "./RecentPreview";
import { SpaceTile } from "./SpaceTile";
import { OwnerPicker, useOwnerName } from "./OwnerFilter";
import { useFetchedJson } from "./use-fetched-json";

const TYPE_OPTIONS = [
  { value: "doc", label: "Documents" },
  { value: "whiteboard", label: "Whiteboards" },
  { value: "slides", label: "Slide decks" },
  { value: "file", label: "Files" },
  { value: "form", label: "Forms" },
  { value: "folder", label: "Folders" },
];
const MODIFIED_OPTIONS = [
  { value: "week", label: "Past 7 days" },
  { value: "month", label: "Past 30 days" },
  { value: "year", label: "Past year" },
];

export function recentMeta(item: HomeItem): string {
  if (item.kind === "form" && item.responses) {
    return item.responses === 1 ? "1 response" : `${item.responses} responses`;
  }
  return relativeTime(item.at);
}

function RecentCard({ item, onOpen }: { item: HomeItem; onOpen: (href: string) => void }) {
  return (
    <CoverCard
      data-testid={`home-recent-${item.id}`}
      onOpen={() => onOpen(item.href)}
      cover={<RecentPreview item={item} />}
      coverStyle={{ borderBottom: "1px solid var(--color-border)" }}
      title={item.title || "Untitled"}
      facts={
        <span className="flex">
          <span className="truncate" title={item.spaceLabel}>
            {item.spaceLabel},
          </span>
          <span className="shrink-0 whitespace-pre"> {recentMeta(item)}</span>
        </span>
      }
    />
  );
}

function RecentSkeletons() {
  return (
    <div role="status" aria-label="Loading Home" data-testid="home-loading" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="overflow-hidden rounded-os-card border border-border bg-card">
          <Skeleton className="h-[156px] rounded-none max-md:h-[120px]" />
          <div className="flex h-[78px] flex-col gap-2.5 p-4">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

function MeetingCard({ meeting, onOpen }: { meeting: HomeMeeting; onOpen: (href: string) => void }) {
  const when = meetingWhen(meeting.startsAt, useUserTimeZone());
  const space: SpaceLink | null = meeting.space;
  return (
    <div data-testid={`home-meeting-${meeting.id}`} className="flex min-w-0 flex-col gap-3 rounded-os-card border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        {space && <SpaceTile id={space.id} name={space.name} iconEmoji={space.iconEmoji} size="md" />}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{meeting.title}</p>
          <p className="text-xs text-muted-foreground" data-testid="home-meeting-when">
            {when.text}
          </p>
        </div>
      </div>
      {meeting.docs.length > 0 && (
        <ul className="flex flex-col gap-1">
          {meeting.docs.map((doc) => (
            <li key={doc.id}>
              <button
                type="button"
                data-testid={`home-meeting-doc-${doc.id}`}
                onClick={() => onOpen(doc.href)}
                className="w-full truncate rounded-md px-2 py-1 text-left text-sm text-foreground hover:bg-os-hover"
              >
                {doc.title || "Untitled"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Section({ title, testid, children }: { title: string; testid: string; children: React.ReactNode }) {
  return (
    <section data-testid={testid} className="flex flex-col gap-2">
      <SectionHeading title={title} />
      {children}
    </section>
  );
}

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function SearchResults({ rows, onOpen, onClear }: { rows: HomeSearchRow[]; onOpen: (href: string) => void; onClear: () => void }) {
  if (rows.length === 0) return <NoResults title="Nothing in Drive matches" onClear={onClear} />;
  return (
    <ul data-testid="home-search-results" className={`${ROWS_CLASS} divide-y divide-border`}>
      {rows.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onOpen(r.href)} className="flex w-full flex-col gap-0.5 px-4 py-2 text-left hover:bg-os-hover">
            <span className="truncate text-sm font-medium text-foreground">{r.title || "Untitled"}</span>
            <span className="truncate text-xs text-muted-foreground">
              {r.spaceLabel}
              {r.ownerName ? `, ${r.ownerName}` : ""}, edited {relativeTime(r.at)}
            </span>
            {r.snippet && <span className="truncate text-xs text-muted-foreground">{r.snippet}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function SearchSection({ spaces, onOpen, actions }: { spaces: SpaceLink[]; onOpen: (href: string) => void; actions?: ReactNode }) {
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [type, setType] = useSearchParamState("f.type");
  const [space, setSpace] = useSearchParamState("f.space");
  const [owner, setOwner] = useSearchParamState("f.owner");
  const [modified, setModified] = useSearchParamState("f.modified");
  const filters = useMemo<HomeSearchFilters>(
    () => ({
      type: type || NO_HOME_FILTERS.type,
      space: space || NO_HOME_FILTERS.space,
      owner: owner || NO_HOME_FILTERS.owner,
      modified: modified || NO_HOME_FILTERS.modified,
    }),
    [type, space, owner, modified],
  );
  const clear = () => {
    setQuery("");
    for (const set of [setType, setSpace, setOwner, setModified]) set("");
  };
  const setFilter = { type: setType, space: setSpace, owner: setOwner, modified: setModified };
  const typed = useDebounced(query.trim(), 300);
  const q = typed.length < HOME_MIN_QUERY ? "" : typed;
  const url = useMemo(() => (q || hasHomeFilter(filters) ? `/api/drive/home-search?${new URLSearchParams({ q, ...filters })}` : null), [q, filters]);
  const results = useFetchedJson<{ rows: HomeSearchRow[] }>(url);
  const spaceOptions = [
    { value: "mine", label: "My Drive" },
    { value: "lab", label: "Lab" },
    ...spaces.map((s) => ({ value: s.id, label: s.name })),
  ];
  const ownerName = useOwnerName(owner);
  const column = (key: keyof HomeSearchFilters, label: string, icon: LucideIcon, options: { value: string; label: string }[]) =>
    choiceFilter({
      key,
      label,
      icon,
      value: filters[key] === NO_HOME_FILTERS[key] ? null : filters[key],
      options,
      onChange: (next) => setFilter[key](next ?? ""),
    });
  return (
    <div className="flex flex-col gap-3">
      <div data-testid="home-filters">
        <FilterBar
          search={{ value: query, onChange: setQuery, placeholder: "Search everything in Drive" }}
          columns={[
            column("type", "Type", Shapes, TYPE_OPTIONS),
            column("space", "Space", Layers, spaceOptions),
            {
              key: "owner",
              label: "Owner",
              icon: User,
              count: owner ? 1 : 0,
              summary: ownerName,
              onClear: () => setOwner(""),
              renderPicker: ({ autoFocus }) => <OwnerPicker value={owner} onChange={setOwner} autoFocus={autoFocus} />,
            },
            column("modified", "Modified", Clock, MODIFIED_OPTIONS),
          ]}
          end={actions}
        />
      </div>
      {url && results.status === "ready" && <SearchResults rows={results.data.rows} onOpen={onOpen} onClear={clear} />}
      {url && results.status === "loading" && <SkeletonRows rows={4} label="Searching" />}
      {url && results.status === "error" && <p className="text-sm text-muted-foreground">Couldn't search Drive. Try again.</p>}
    </div>
  );
}

/** Drive's landing page: search, your next meetings and their docs, what you opened or edited last, and your favorites. */
export function HomePanel({ spaces, onOpen, actions }: { spaces: SpaceLink[]; onOpen: (href: string) => void; actions?: ReactNode }) {
  const home = useFetchedJson<HomeData>("/api/drive/home");
  const data = home.status === "ready" ? home.data : null;
  return (
    <div data-testid="drive-home" className="flex min-w-0 flex-1 flex-col gap-6">
      <PageTitle hidden>Home</PageTitle>
      <SearchSection spaces={spaces} onOpen={onOpen} actions={actions} />
      {home.status === "error" && <p className="text-sm text-muted-foreground">Couldn't load Home.</p>}
      {home.status === "loading" && <RecentSkeletons />}
      {data && data.meetings.length > 0 && (
        <Section title="For your next meetings" testid="home-meetings">
          <div className="grid gap-3 md:grid-cols-2">
            {data.meetings.map((m) => (
              <MeetingCard key={m.id} meeting={m} onOpen={onOpen} />
            ))}
          </div>
        </Section>
      )}
      {data && (
        <Section title="Recent" testid="home-recents">
          {data.recents.length === 0 ? (
            <EmptyState art="recent" title="Nothing opened yet" className="border border-border bg-card rounded-xl">
              Documents and files you open or edit show up here.
            </EmptyState>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.recents.map((item) => (
                <RecentCard key={item.id} item={item} onOpen={onOpen} />
              ))}
            </div>
          )}
        </Section>
      )}
      {data && (
        <Section title="Favorites" testid="home-favorites">
          {data.starred.length === 0 ? (
            <Card className="p-4 text-sm text-muted-foreground">
              No favorites yet. Documents you add from their top bar or the Drive menu show up here.
            </Card>
          ) : (
            <ul className={`${ROWS_CLASS} divide-y divide-border`}>
              {data.starred.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid={`home-favorite-${item.id}`}
                    onClick={() => onOpen(item.href)}
                    className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-os-hover"
                  >
                    <span aria-hidden data-testid="home-favorite-icon" className="inline-flex shrink-0">
                      {homeItemIcon(item)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{item.title || "Untitled"}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item.spaceLabel}, {relativeTime(item.at)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
