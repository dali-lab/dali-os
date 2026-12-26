import { PageTitle } from "~/components/PageTitle";
import type { ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { CalendarDays, Clock, Coffee, FolderKanban, GraduationCap, MapPin, Plus, Shapes, UserRound, Users } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { LoadMore } from "~/components/ui/Pager";
import { Tabs } from "~/components/ui/Tabs";
import { FilterBar, choiceFilter, listFilter } from "~/components/FilterBar";
import { Select } from "~/components/ui/floating";
import { useClientSlice } from "~/hooks/useClientSlice";
import { cn } from "~/lib/cn";
import { useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";
import { CommunitySearch } from "~/members/components/CommunitySearch";
import { DEFAULT_EVENT_WINDOW_DAYS, NO_PEOPLE_FILTERS, hasPeopleFilters, whyLine, type CommunityPerson, type CommunityPlace, type CommunityViewer, type EventFilters, type PeopleFilters } from "~/members/lib/community";
import type { CommunityEvent, CommunityFilterOptions } from "~/members/lib/community.server";
import {
  eventDateBlock,
  eventWhenShort,
  goingText,
  peopleCountLabel,
  placeSummary,
  shortYear,
} from "~/members/lib/community-view";

export type CommunityTab = "people" | "events";
export type PeopleSort = "match" | "name";
export type PlaceHead = { label: string; peopleCount: number; eventsCount: number; classmates: number };

export const DEFAULT_EVENT_FILTERS: Omit<EventFilters, "query"> = {
  host: "all",
  mode: "all",
  withinDays: DEFAULT_EVENT_WINDOW_DAYS,
};

const WHO_OPTIONS = [
  { value: "alumni", label: "Alumni" },
  { value: "students", label: "Students" },
] as const;

const OPEN_TO_OPTIONS = [
  { value: "coffee", label: "Coffee chats" },
  { value: "resume", label: "Resume reviews" },
] as const;

const WINDOW_OPTIONS = [
  { value: "7", label: "Next 7 days" },
  { value: "30", label: "Next 30 days" },
  { value: "90", label: "Next 3 months" },
];
const HOST_OPTIONS = [
  { value: "alumni", label: "Alumni" },
  { value: "dali", label: "DALI" },
] as const;
const MODE_OPTIONS = [
  { value: "inPerson", label: "In person" },
  { value: "online", label: "Online" },
] as const;

function peopleFilterColumns(filters: PeopleFilters, onChange: (next: PeopleFilters) => void, options: CommunityFilterOptions) {
  const set = (patch: Partial<PeopleFilters>) => onChange({ ...filters, ...patch });
  return [
    choiceFilter({
      key: "who",
      label: "Who",
      icon: Users,
      value: filters.who === "all" ? null : filters.who,
      options: WHO_OPTIONS,
      onChange: (who) => set({ who: who ?? "all" }),
    }),
    ...(options.classYears.length > 0
      ? [
          listFilter({
            key: "class",
            label: "Class",
            icon: GraduationCap,
            values: filters.classYears.map(String),
            options: options.classYears.map((c) => ({ value: String(c.value), label: String(c.value) })),
            onChange: (years) => set({ classYears: years.map(Number) }),
          }),
        ]
      : []),
    ...(options.roles.length > 0
      ? [
          listFilter({
            key: "role",
            label: "Role at DALI",
            icon: Shapes,
            values: filters.roles,
            options: options.roles.map((r) => ({ value: r.value, label: r.value })),
            onChange: (roles) => set({ roles }),
          }),
        ]
      : []),
    ...(options.projects.length > 0
      ? [
          listFilter({
            key: "project",
            label: "Project",
            icon: FolderKanban,
            values: filters.projectIds,
            options: options.projects.map((p) => ({ value: p.id, label: `${p.name}, ${p.term}` })),
            onChange: (projectIds) => set({ projectIds }),
          }),
        ]
      : []),
    listFilter({
      key: "open-to",
      label: "Open to",
      icon: Coffee,
      values: filters.openTo,
      options: OPEN_TO_OPTIONS,
      onChange: (openTo) => set({ openTo }),
    }),
    choiceFilter({
      key: "active",
      label: "Active",
      icon: Clock,
      value: filters.activeThisWeek ? "week" : null,
      options: [{ value: "week", label: "This week" }],
      onChange: (next) => set({ activeThisWeek: next === "week" }),
    }),
  ];
}

type EventFilterValues = Omit<EventFilters, "query">;

function eventFilterColumns(filters: EventFilterValues, onChange: (next: EventFilterValues) => void) {
  return [
    choiceFilter({
      key: "date",
      label: "Date",
      icon: CalendarDays,
      scope: true,
      value: filters.withinDays == null ? null : String(filters.withinDays),
      options: WINDOW_OPTIONS,
      onChange: (days) => onChange({ ...filters, withinDays: days === null ? null : Number(days) }),
    }),
    choiceFilter({
      key: "host",
      label: "Hosted by",
      icon: UserRound,
      value: filters.host === "all" ? null : filters.host,
      options: HOST_OPTIONS,
      onChange: (host) => onChange({ ...filters, host: host ?? "all" }),
    }),
    choiceFilter({
      key: "where",
      label: "Where",
      icon: MapPin,
      value: filters.mode === "all" ? null : filters.mode,
      options: MODE_OPTIONS,
      onChange: (mode) => onChange({ ...filters, mode: mode ?? "all" }),
    }),
  ];
}

function ActivityMarker({ activity }: { activity: CommunityPerson["activity"] }) {
  if (!activity) return null;
  const today = activity === "today";
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        data-activity={activity}
        className={cn("h-2 w-2 rounded-full border border-os-green", today && "bg-os-green")}
      />
      {today ? "Active today" : "This week"}
    </span>
  );
}

export function PersonRow({ person, viewer }: { person: CommunityPerson; viewer: CommunityViewer }) {
  const why = whyLine(person, viewer);
  const sub = [person.currentJob, person.location].filter(Boolean).join(" · ");
  const year = shortYear(person.classYear);
  return (
    <Link
      to={`/members/${person.id}`}
      className="flex items-start gap-2.5 rounded-os-item px-2 py-2 transition-colors hover:bg-muted"
    >
      <Avatar photoUrl={person.photoUrl} name={person.name} size="sm" userId={person.id} className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm text-foreground">
            {person.name}
            {year && <span className="text-muted-foreground"> {year}</span>}
          </span>
          {person.isStudent && (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
              Student
            </span>
          )}
          {person.openToCoffeeChats && (
            <Coffee className="size-icon-sm shrink-0 text-muted-foreground" aria-label="Open to coffee chats" />
          )}
          <ActivityMarker activity={person.activity} />
        </span>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
        {why && <span className="block truncate text-xs text-os-accent-ink">{why}</span>}
      </span>
    </Link>
  );
}

function DateBlock({ startsAt, tz, source }: { startsAt: string; tz: string; source: CommunityEvent["source"] }) {
  const { month, day } = eventDateBlock(startsAt, tz);
  return (
    <span
      className={cn(
        "flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-os-item text-navy-deep",
        source === "dali" ? "bg-accent-pink" : "bg-accent-yellow",
      )}
    >
      <span className="text-xs font-bold leading-none">{month}</span>
      <span className="mt-0.5 text-lg font-bold leading-none">{day}</span>
    </span>
  );
}

export { DateBlock };

function RsvpButton({ event }: { event: CommunityEvent }) {
  const fetcher = useFetcher();
  useFetcherErrorToast(fetcher);
  const pending = fetcher.formData?.get("going");
  const going = pending != null ? pending === "true" : event.viewerGoing;
  return (
    <fetcher.Form method="post" onClick={(e) => e.stopPropagation()}>
      <input type="hidden" name="intent" value="rsvp" />
      <input type="hidden" name="eventId" value={event.id} />
      <input type="hidden" name="going" value={String(!going)} />
      <Button pending={fetcher.state !== "idle"} type="submit" variant={going ? "secondary" : "primary"}>
        {going ? "Going" : "RSVP"}
      </Button>
    </fetcher.Form>
  );
}

export function EventRow({
  event,
  tz,
  onOpen,
}: {
  event: CommunityEvent;
  tz: string;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-os-item px-2 py-2 transition-colors hover:bg-muted">
      <button type="button" onClick={() => onOpen(event.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <DateBlock startsAt={event.startsAt} tz={tz} source={event.source} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{event.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{eventWhenShort(event, tz)}</span>
          <span className="mt-1 flex items-center gap-1.5 text-xs text-os-muted">
            {event.attendees.length > 0 && (
              <span className="flex -space-x-1">
                {event.attendees.slice(0, 3).map((a) => (
                  <Avatar key={a.id} photoUrl={a.photoUrl} name={a.name} size="xs" className="ring-2 ring-card" />
                ))}
              </span>
            )}
            {event.source === "alumni" && <span>{goingText(event)}</span>}
          </span>
        </span>
      </button>
      {event.source === "alumni" && <RsvpButton event={event} />}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-3 last:mb-0">
      <h3 className="py-1.5 text-xs font-semibold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function HostRow({ onHost }: { onHost: () => void }) {
  return (
    <button
      type="button"
      onClick={onHost}
      className="flex items-center gap-3 rounded-os-card border border-dashed border-border px-3 py-3 text-left transition-colors hover:bg-muted"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-os-item bg-accent-yellow/30 text-os-accent-ink">
        <Plus className="size-icon-lg" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">Host an event</span>
        <span className="block text-xs text-muted-foreground">Drinks, a talk, a study night. It goes on the map.</span>
      </span>
    </button>
  );
}

export type CommunityColumnProps = {
  title: string;
  canHost: boolean;
  onHost: () => void;
  tab: CommunityTab;
  tabHref: (tab: CommunityTab) => string;
  peopleCount: number;
  eventsCount: number;
  query: string;
  onQuery: (q: string) => void;
  searchPlaces: CommunityPlace<CommunityPerson>[];
  searchPeople: CommunityPerson[];
  onPickPlace: (keys: string[], name: string) => void;
  viewer: CommunityViewer;
  tz: string;
  filterOptions: CommunityFilterOptions;
  peopleFilters: PeopleFilters;
  onPeopleFilters: (f: PeopleFilters) => void;
  eventFilters: EventFilterValues;
  onEventFilters: (f: EventFilterValues) => void;
  sort: PeopleSort;
  onSort: (s: PeopleSort) => void;
  people: CommunityPerson[];
  placeHead: PlaceHead | null;
  onClearPlace: () => void;
  eventsOnMap: CommunityEvent[];
  eventsOnline: CommunityEvent[];
  onOpenEvent: (id: string) => void;
  unplaced: number;
  hasLocation: boolean;
};

export function CommunityColumn(p: CommunityColumnProps) {
  const { visible, pager } = useClientSlice(p.people, {
    resetKey: JSON.stringify([p.query, p.peopleFilters, p.sort, p.placeHead?.label ?? null]),
  });
  const peopleTab = p.tab === "people";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <PageTitle hidden>{p.title}</PageTitle>
      <Tabs
        size="sm"
        label="Show"
        stretch
        className="shrink-0"
        items={[
          { label: "People", count: p.peopleCount, active: peopleTab, href: p.tabHref("people") },
          { label: "Events", count: p.eventsCount, active: !peopleTab, href: p.tabHref("events") },
        ]}
      />

      <CommunitySearch
        tab={p.tab}
        value={p.query}
        onChange={p.onQuery}
        placeName={p.placeHead?.label ?? null}
        onClearPlace={p.onClearPlace}
        places={p.searchPlaces}
        people={p.searchPeople}
        onPickPlace={p.onPickPlace}
      />
      <FilterBar
        key={p.tab}
        columns={
          peopleTab
            ? peopleFilterColumns(p.peopleFilters, p.onPeopleFilters, p.filterOptions)
            : eventFilterColumns(p.eventFilters, p.onEventFilters)
        }
        onClearAll={() =>
          peopleTab
            ? p.onPeopleFilters(NO_PEOPLE_FILTERS)
            : p.onEventFilters({ ...DEFAULT_EVENT_FILTERS, withinDays: p.eventFilters.withinDays })
        }
      />

      {p.placeHead && (
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold text-foreground">{p.placeHead.label}</h2>
          <p className="text-xs text-muted-foreground">
            {placeSummary(p.tab, {
              people: p.placeHead.peopleCount,
              events: p.placeHead.eventsCount,
              classmates: p.placeHead.classmates,
            })}
          </p>
        </div>
      )}

      {peopleTab ? (
        <>
          {!p.placeHead && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{peopleCountLabel(p.people.length, null)}</span>
              <Select
                value={p.sort}
                onChange={p.onSort}
                options={[
                  { value: "match", label: "Best match" },
                  { value: "name", label: "Name" },
                ]}
                ariaLabel="Sort"
              />
            </div>
          )}
          <div>
            {p.people.length === 0 ? (
              <NoResults
                compact
                title="No one matches"
                onClear={
                  p.query.trim() || hasPeopleFilters(p.peopleFilters)
                    ? () => {
                        p.onQuery("");
                        p.onPeopleFilters(NO_PEOPLE_FILTERS);
                      }
                    : undefined
                }
              />
            ) : (
              visible.map((person) => <PersonRow key={person.id} person={person} viewer={p.viewer} />)
            )}
            <LoadMore {...pager} />
          </div>
          {p.unplaced > 0 && (
            <p className="text-xs text-os-muted">
              {p.unplaced} more {p.unplaced === 1 ? "alum has" : "alumni have"} no location yet.
            </p>
          )}
          {!p.hasLocation && (
            <Link to="/profile" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Add where you're based
            </Link>
          )}
        </>
      ) : (
        <>
          {p.canHost && <HostRow onHost={p.onHost} />}
          {p.eventsOnMap.length === 0 && p.eventsOnline.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No upcoming events.</p>
          ) : (
            <>
              {p.eventsOnMap.length > 0 &&
                (p.placeHead ? (
                  <div>
                    {p.eventsOnMap.map((e) => (
                      <EventRow key={e.id} event={e} tz={p.tz} onOpen={p.onOpenEvent} />
                    ))}
                  </div>
                ) : (
                  <Group title={`${p.eventsOnMap.length} in this view`}>
                    {p.eventsOnMap.map((e) => (
                      <EventRow key={e.id} event={e} tz={p.tz} onOpen={p.onOpenEvent} />
                    ))}
                  </Group>
                ))}
              {p.eventsOnline.length > 0 && (
                <Group title="Online">
                  {p.eventsOnline.map((e) => (
                    <EventRow key={e.id} event={e} tz={p.tz} onOpen={p.onOpenEvent} />
                  ))}
                </Group>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
