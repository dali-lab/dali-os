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
import type { SelectOption } from "~/components/ui/floating";
import { driveSpaceIcon, driveTypeIcon } from "~/components/drive/filter-icons";
import { homeItemIcon } from "~/components/drive/item-icons";
import { RecentPreview } from "./RecentPreview";
import { SpaceTile } from "./SpaceTile";
import { OwnerPicker, useOwnerName } from "./OwnerFilter";
import { useHomeItemMenu } from "./home-menu";
import { useVersionedJson } from "./use-fetched-json";

const TYPE_OPTIONS = [
  { value: "doc", label: "Documents", icon: driveTypeIcon("doc") },
  { value: "whiteboard", label: "Whiteboards", icon: driveTypeIcon("whiteboard") },
  { value: "slides", label: "Slide decks", icon: driveTypeIcon("slides") },
  { value: "file", label: "Files", icon: driveTypeIcon("file") },
  { value: "form", label: "Forms", icon: driveTypeIcon("form") },
  { value: "folder", label: "Folders", icon: driveTypeIcon("folder") },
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
  const { button, wrap } = useHomeItemMenu(item, onOpen, { card: true });
  return wrap(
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
      menu={button}
    />,
  );
}

/** Two rows of four; a phone's single column stops at four. */
const RECENT_GRID = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4 max-sm:[&>*:nth-child(n+5)]:hidden";

function RecentSkeletons() {
  return (
    <div role="status" aria-label="Loading Home" data-testid="home-loading" className={RECENT_GRID}>
      {Array.from({ length: 8 }, (_, i) => (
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

/** A row that opens the item, with its icon first and its ⋯ last. */
function MenuRow({ item, onOpen, testid, children }: { item: HomeItem; onOpen: (href: string) => void; testid: string; children: ReactNode }) {
  const { button, wrap } = useHomeItemMenu(item, onOpen);
  return wrap(
    <li className="group flex items-center hover:bg-os-hover">
      <button
        type="button"
        data-testid={testid}
        onClick={() => onOpen(item.href)}
        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left text-sm"
      >
        <span aria-hidden data-testid="home-row-icon" className="inline-flex shrink-0">
          {homeItemIcon(item)}
        </span>
        {children}
      </button>
      {button && <span className="flex shrink-0 items-center pr-2">{button}</span>}
    </li>,
  );
}

function SearchResults({ rows, onOpen, onClear }: { rows: HomeSearchRow[]; onOpen: (href: string) => void; onClear: () => void }) {
  if (rows.length === 0) return <NoResults title="Nothing in Drive matches" onClear={onClear} />;
  return (
    <ul data-testid="home-search-results" className={`${ROWS_CLASS} divide-y divide-border`}>
      {rows.map((r) => (
        <MenuRow key={r.id} item={r} onOpen={onOpen} testid={`home-result-${r.id}`}>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-medium text-foreground">{r.title || "Untitled"}</span>
            <span className="truncate text-xs text-muted-foreground">
              {r.spaceLabel}
              {r.ownerName ? `, ${r.ownerName}` : ""}, edited {relativeTime(r.at)}
            </span>
            {r.snippet && <span className="truncate text-xs text-muted-foreground">{r.snippet}</span>}
          </span>
        </MenuRow>
      ))}
    </ul>
  );
}

function SearchSection({ spaces, onOpen, actions, version, hidden }: { spaces: SpaceLink[]; onOpen: (href: string) => void; actions?: ReactNode; version: number; hidden: ReadonlySet<string> }) {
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
  const results = useVersionedJson<{ rows: HomeSearchRow[] }>(url, version).fetched;
  const spaceOptions = [
    { value: "mine", label: "My Drive", icon: driveSpaceIcon("mine") },
    { value: "lab", label: "Lab", icon: driveSpaceIcon("lab") },
    ...spaces.map((s) => ({ value: s.id, label: s.name, icon: <SpaceTile id={s.id} name={s.name} iconEmoji={s.iconEmoji} /> })),
  ];
  const ownerName = useOwnerName(owner);
  const column = (key: keyof HomeSearchFilters, label: string, icon: LucideIcon, options: SelectOption<string>[]) =>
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
      {url && results.status === "ready" && <SearchResults rows={results.data.rows.filter((r) => !hidden.has(r.id))} onOpen={onOpen} onClear={clear} />}
      {url && results.status === "loading" && <SkeletonRows rows={4} label="Searching" />}
      {url && results.status === "error" && <p className="text-sm text-muted-foreground">Couldn't search Drive. Try again.</p>}
    </div>
  );
}

const NONE_HIDDEN: ReadonlySet<string> = new Set();

/** Drive's landing page: search, your next meetings and their docs, what you opened or edited last, and your favorites. */
export function HomePanel({
  spaces,
  onOpen,
  actions,
  version = 0,
  hidden = NONE_HIDDEN,
  onRefreshing,
}: {
  spaces: SpaceLink[];
  onOpen: (href: string) => void;
  actions?: ReactNode;
  /** Goes up after a change, to load everything again. */
  version?: number;
  /** Items being moved or deleted, already gone from the page. */
  hidden?: ReadonlySet<string>;
  onRefreshing?: (refreshing: boolean) => void;
}) {
  const { fetched: home, refreshing } = useVersionedJson<HomeData>("/api/drive/home", version);
  useEffect(() => {
    onRefreshing?.(refreshing);
    return () => onRefreshing?.(false);
  }, [refreshing, onRefreshing]);
  const data = useMemo(() => {
    if (home.status !== "ready") return null;
    const shown = (items: HomeItem[]) => items.filter((i) => !hidden.has(i.id));
    return { ...home.data, recents: shown(home.data.recents), starred: shown(home.data.starred) };
  }, [home, hidden]);
  return (
    <div data-testid="drive-home" className="flex min-w-0 flex-1 flex-col gap-6">
      <PageTitle hidden>Home</PageTitle>
      <SearchSection spaces={spaces} onOpen={onOpen} actions={actions} version={version} hidden={hidden} />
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
            <div className={RECENT_GRID}>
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
                <MenuRow key={item.id} item={item} onOpen={onOpen} testid={`home-favorite-${item.id}`}>
                  <span className="min-w-0 flex-1 truncate text-foreground">{item.title || "Untitled"}</span>
                  <span className="max-w-2/5 shrink-0 truncate text-xs text-muted-foreground">
                    {item.spaceLabel}, {relativeTime(item.at)}
                  </span>
                </MenuRow>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
