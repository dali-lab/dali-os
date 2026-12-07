import { useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { Select } from "~/components/ui/floating";
import { SearchInput } from "~/components/ui/SearchInput";
import { filterPillClass } from "~/components/ui/floating/styles";
import { relativeTime } from "~/lib/relative-time";
import { cn } from "~/lib/cn";
import { categorize } from "~/lib/file-type";
import {
  meetingWhen,
  NO_HOME_FILTERS,
  type HomeData,
  type HomeItem,
  type HomeItemKind,
  type HomeMeeting,
  type HomeSearchRow,
  type HomeSearchFilters,
  type SpaceLink,
} from "~/drive/lib/space-ui";
import { SpaceTile } from "./SpaceTile";
import { useFetchedJson } from "./use-fetched-json";

const TYPE_OPTIONS = [
  { value: "all", label: "Type" },
  { value: "doc", label: "Documents" },
  { value: "whiteboard", label: "Whiteboards" },
  { value: "slides", label: "Slide decks" },
  { value: "file", label: "Files" },
  { value: "form", label: "Forms" },
  { value: "folder", label: "Folders" },
];
const OWNER_OPTIONS = [
  { value: "all", label: "Owner" },
  { value: "me", label: "Owned by you" },
  { value: "others", label: "Owned by others" },
];
const MODIFIED_OPTIONS = [
  { value: "any", label: "Modified" },
  { value: "week", label: "Past 7 days" },
  { value: "month", label: "Past 30 days" },
  { value: "year", label: "Past year" },
];

const PREVIEW_FILL: Record<HomeItemKind, string> = {
  doc: "bg-os-card",
  form: "bg-[var(--os-role-violet-fill)]",
  whiteboard: "bg-[var(--os-role-cyan-fill)]",
  slides: "bg-[var(--os-role-amber-fill)]",
  file: "bg-[var(--os-role-slate-fill)]",
  folder: "bg-[var(--os-role-sand-fill)]",
};

const SHEET = "flex h-[100px] w-32 shrink-0 flex-col rounded-t-md bg-os-bg px-3 py-3.5";

function DocSheet() {
  return (
    <div className={cn(SHEET, "gap-[7px]")}>
      <span className="h-[7px] w-[70px] rounded-[3px] bg-os-fg" />
      <span className="h-1 rounded-sm bg-os-container" />
      <span className="h-1 rounded-sm bg-os-container" />
      <span className="h-1 w-20 rounded-sm bg-os-container" />
      <span className="h-1 rounded-sm bg-os-container" />
    </div>
  );
}

function FormSheet() {
  return (
    <div className={cn(SHEET, "gap-2")}>
      <span className="h-1.5 w-[60px] rounded-[3px] bg-[var(--os-role-violet-ink)]" />
      <span className="h-3.5 rounded-[4px] border border-os-container" />
      <span className="h-1.5 w-[50px] rounded-[3px] bg-os-container" />
      <span className="h-3.5 rounded-[4px] border border-os-container" />
    </div>
  );
}

const IMAGE_BARS = [
  { h: "h-12", o: "opacity-35" },
  { h: "h-[76px]", o: "opacity-60" },
  { h: "h-[60px]", o: "opacity-45" },
  { h: "h-[88px]", o: "" },
];

function ImagePlaceholder() {
  return (
    <div data-testid="image-placeholder" aria-hidden className="flex h-full w-full items-end justify-center gap-2.5 bg-[var(--os-role-teal-fill)] px-5 pb-[18px]">
      {IMAGE_BARS.map((bar, i) => (
        <span key={i} className={cn("w-[30px] shrink-0 rounded-[4px] bg-[var(--os-role-teal-ink)]", bar.h, bar.o)} />
      ))}
    </div>
  );
}

function ImageThumb({ fileId }: { fileId: string }) {
  const fetched = useFetchedJson<{ url: string }>(`/api/drive/preview?fileId=${encodeURIComponent(fileId)}`);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative h-full w-full">
      {!loaded && <ImagePlaceholder />}
      {fetched.status === "ready" && (
        <img
          src={fetched.data.url}
          alt=""
          onLoad={() => setLoaded(true)}
          className={cn("absolute inset-0 h-full w-full object-cover", loaded ? "" : "invisible")}
        />
      )}
    </div>
  );
}

function RecentPreview({ item }: { item: HomeItem }) {
  if (item.kind === "file" && categorize({ fileName: item.title, contentType: item.contentType ?? "" }) === "image") {
    return <ImageThumb fileId={item.id} />;
  }
  return (
    <div data-testid="drawn-preview" aria-hidden className={cn("flex h-full w-full justify-center pt-4", PREVIEW_FILL[item.kind])}>
      {item.kind === "form" ? <FormSheet /> : <DocSheet />}
    </div>
  );
}

export function recentMeta(item: HomeItem): string {
  if (item.kind === "form" && item.responses != null) {
    if (item.responses === 0) return "No responses yet";
    return item.responses === 1 ? "1 response" : `${item.responses} responses`;
  }
  return `${item.activity ?? "edited"} ${relativeTime(item.at)}`;
}

function RecentCard({ item, onOpen }: { item: HomeItem; onOpen: (href: string) => void }) {
  return (
    <button
      type="button"
      data-testid={`home-recent-${item.id}`}
      onClick={() => onOpen(item.href)}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-os-container bg-os-bg text-left transition-colors hover:bg-os-hover"
    >
      <div className="h-[116px] shrink-0 overflow-hidden">
        <RecentPreview item={item} />
      </div>
      <div className="flex min-w-0 flex-col gap-[3px] px-3.5 py-3">
        <p className="truncate text-sm font-semibold leading-[18px] text-os-fg">{item.title || "Untitled"}</p>
        <p className="truncate text-xs leading-4 text-os-grey">
          {item.spaceLabel} · {recentMeta(item)}
        </p>
      </div>
    </button>
  );
}

function MeetingCard({ meeting, onOpen }: { meeting: HomeMeeting; onOpen: (href: string) => void }) {
  const when = meetingWhen(meeting.startsAt);
  const space: SpaceLink | null = meeting.space;
  return (
    <div data-testid={`home-meeting-${meeting.id}`} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        {space && <SpaceTile id={space.id} name={space.name} iconEmoji={space.iconEmoji} size="md" />}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{meeting.title}</p>
          <p className={cn("text-xs", when.today ? "text-os-accent" : "text-muted-foreground")} data-testid="home-meeting-when">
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
                className="w-full truncate rounded-md px-2 py-1 text-left text-[13px] text-foreground hover:bg-os-hover"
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
    <section data-testid={testid} className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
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

function SearchResults({ rows, onOpen }: { rows: HomeSearchRow[]; onOpen: (href: string) => void }) {
  if (rows.length === 0) return <p className="text-[13px] text-muted-foreground">No matches.</p>;
  return (
    <ul data-testid="home-search-results" className="flex flex-col divide-y divide-border/50">
      {rows.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onOpen(r.href)} className="flex w-full flex-col gap-0.5 rounded-md px-2 py-2 text-left hover:bg-os-hover">
            <span className="truncate text-[13px] font-medium text-foreground">{r.title || "Untitled"}</span>
            <span className="truncate text-xs text-muted-foreground">
              {r.spaceLabel}
              {r.ownerName ? ` · ${r.ownerName}` : ""} · edited {relativeTime(r.at)}
            </span>
            {r.snippet && <span className="truncate text-xs text-muted-foreground">{r.snippet}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function SearchSection({ spaces, onOpen }: { spaces: SpaceLink[]; onOpen: (href: string) => void }) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<HomeSearchFilters>(NO_HOME_FILTERS);
  const q = useDebounced(query.trim(), 300);
  const url = useMemo(() => (q.length >= 2 ? `/api/drive/home-search?${new URLSearchParams({ q, ...filters })}` : null), [q, filters]);
  const results = useFetchedJson<{ rows: HomeSearchRow[] }>(url);
  const spaceOptions = [
    { value: "all", label: "Space" },
    { value: "mine", label: "My Drive" },
    { value: "lab", label: "Lab" },
    ...spaces.map((s) => ({ value: s.id, label: s.name })),
  ];
  const set = (key: keyof HomeSearchFilters) => (value: string) => setFilters((prev) => ({ ...prev, [key]: value }));
  const pill = cn(filterPillClass(), "w-40");
  return (
    <div className="flex flex-col gap-3">
      <SearchInput
        data-testid="home-search"
        aria-label="Search everything in Drive"
        placeholder="Search everything in Drive"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="flex flex-wrap gap-2" data-testid="home-filters">
        <Select value={filters.type} onChange={set("type")} options={TYPE_OPTIONS} ariaLabel="Filter by type" buttonClassName={pill} />
        <Select value={filters.space} onChange={set("space")} options={spaceOptions} ariaLabel="Filter by space" buttonClassName={pill} />
        <Select value={filters.owner} onChange={set("owner")} options={OWNER_OPTIONS} ariaLabel="Filter by owner" buttonClassName={pill} />
        <Select value={filters.modified} onChange={set("modified")} options={MODIFIED_OPTIONS} ariaLabel="Filter by modified date" buttonClassName={pill} />
      </div>
      {url && (results.status === "ready" ? <SearchResults rows={results.data.rows} onOpen={onOpen} /> : <p className="text-[13px] text-muted-foreground">Searching…</p>)}
    </div>
  );
}

/** Drive's landing page: search, your next meetings and their docs, what you opened or edited last, and your stars. */
export function HomePanel({ spaces, onOpen }: { spaces: SpaceLink[]; onOpen: (href: string) => void }) {
  const home = useFetchedJson<HomeData>("/api/drive/home");
  const data = home.status === "ready" ? home.data : null;
  return (
    <div data-testid="drive-home" className="flex min-w-0 flex-1 flex-col gap-6">
      <h1 className="text-[30px] font-bold leading-tight tracking-tight text-foreground">Home</h1>
      <SearchSection spaces={spaces} onOpen={onOpen} />
      {home.status === "error" && <p className="text-[13px] text-muted-foreground">Couldn't load Home.</p>}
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
            <p className="text-[13px] text-muted-foreground">Documents and files you open or edit show up here.</p>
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
        <Section title="Starred" testid="home-starred">
          {data.starred.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Star a document to keep it here.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border/50">
              {data.starred.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid={`home-starred-${item.id}`}
                    onClick={() => onOpen(item.href)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] hover:bg-os-hover"
                  >
                    <Star className="h-3.5 w-3.5 shrink-0 fill-current text-os-accent" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{item.title || "Untitled"}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item.spaceLabel} · {relativeTime(item.at)}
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
