import { Link, useFetchers, useLoaderData, useLocation, useNavigation, useRevalidator, useSearchParams } from "react-router";
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { ComposerState } from "~/calendar/components/composer";
import {
  CalendarSearchBar,
  CalendarSettingsModal,
  CreateEventModal,
  EditMeetingModal,
  EventComposer,
  preloadCalendarOverlays,
} from "~/calendar/components/lazy-overlays";
import { whenIdle } from "~/components/NavPreloader";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  CalendarDays,
  CalendarPlus,
  Clock3,
  Loader2,
  Settings,
  X,
} from "lucide-react";
import { fullName } from "~/lib/display";
import { getZonedYMD, zonedWallTimeUtc } from "~/lib/timezone";
import { formatDayRange, formatPayPeriod, payPeriodFor } from "~/lib/pay-period";
import { useToast } from "~/components/ui/toast";
import { useDialog } from "~/components/ui/dialog";
import { loadCalendarData } from "~/calendar/lib/calendar-loader.server";
import { submitCalendarAction } from "~/calendar/lib/calendar-actions.server";
import { entriesInHoursScope, timesheetWeekBounds } from "~/calendar/lib/timesheet-day";
import type { Route } from "./+types/calendar";
import { Tooltip, InfoTip } from "~/components/ui/floating";
import { buttonClasses } from "~/components/ui/Button";
import { SegmentedTabButtons } from "~/components/ui/SegmentedTabs";
import { Select } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { ROOM_BOOKING_NAV_ITEM } from "~/lib/nav-areas";
import type {
  WhDay,
  CalendarLinkDTO,
  GroupOption,
  UserOption,
  ProjectOption,
  TimeEntryDTO,
  MemberClassDTO,
  ClassDestinationDTO,
  ExternalEventDTO,
  EventAttendeeDTO,
  EventLinkDTO,
  LoaderData,
  EventBlock,
  GroupAvailDay,
  PerUserFree,
  GroupAvailResponse,
  TimesheetHoursScope,
} from "~/calendar/lib/types";
import {
  ADD_EVENT_BTN, EVENT_TEXT, AVAIL_DEEP_GREEN, availabilityTint,
  HOURS, HOUR_PX, SUBDIVISIONS_PER_HOUR, SNAP_HOURS,
  DAY_KEYS,
  toDatetimeLocal, dayHourToLocal,
  ROLE_COLOR_PALETTE, roleColor, timeEntryRoleKey,
  readableTextColor,
  formatHour, formatHourMinute, shiftWeekParam,
} from "~/calendar/lib/event-block";
import {
  WeekGrid, WeekGridEvent, useNow, useRefreshOnFocus,
  workingHoursStripeLayer, DayBg, BlockBlock,
  SelectionPopoverPortal,
  type AllDayBlock,
} from "~/calendar/components/WeekGrid";
import {
  buildExternalLayer,
  buildLoggedSourceIndex,
  buildAllDayItems,
  buildAllDayLayer,
  buildLoggedTimeLayer,
  workEventsOnly,
  linkedEventFor,
  calendarLabels,
  mergeLayers,
  highlightRole,
  perCalendarLegend,
  type CalendarLegendGroup,
  computeRoleBuckets,
  timeEntryRange,
  toGridRange,
  DEFAULT_LAYER_VISIBILITY,
  type LayerVisibility,
} from "~/calendar/lib/layers";
import { isRangeLoading, useCalendarView, ymdUtc } from "~/calendar/lib/use-calendar-view";
import { fetchWindow, loadedWindowCovers, parseAnchor } from "~/calendar/lib/view-window";
import { applyPending, pendingFromFetchers, type PendingSubmission } from "~/calendar/lib/optimistic-layer";
import { useBackgroundSubmissionToasts, useSubmitBackground } from "~/calendar/lib/background-submissions";
import { newPendingId, PendingSubmissionsProvider, usePendingSubmissions } from "~/calendar/lib/pending-submissions";
import { isTrackedMeeting } from "~/calendar/lib/stop-tracking";
import { MonthGrid } from "~/calendar/components/MonthGrid";
import { AgendaView } from "~/calendar/components/AgendaView";
import { TimesheetEditPopover, TimesheetDragPopover, LogHoursDialog } from "~/calendar/components/timesheet";
import { settingsSectionParam } from "~/calendar/lib/settings-section";
import { CalendarSidebar } from "~/calendar/components/CalendarSidebar";
import { SearchEventsButton } from "~/calendar/components/SearchEventsButton";
import { fetchParticipantOptions, useParticipantOptions } from "~/calendar/lib/participant-options";
import { useIsMobile } from "~/hooks/useIsMobile";
import { usePersistedState, stringSetCodec } from "~/hooks/usePersistedState";
import {
  CALENDAR_HIDDEN_CALS_KEY,
  CALENDAR_HOURS_SCOPE_KEY,
  CALENDAR_LAYERS_KEY,
  CALENDAR_ROLE_COLORS_KEY,
  hoursScopeCodec,
  isHoursScope,
  isLayerVisibility,
  isPlainObject,
  layersCodec,
} from "~/calendar/lib/saved-view-prefs";

// `areaSubnav` (not `areaPills`) because calendar renders its own day/week/month
// row unconditionally, so it reserves the flush top spacing.
export const handle = {
  areaSubnav: true,
  // Fill the shell pane so the grid stretches to
  // the edges and hours scroll inside it instead of the page.
  fitViewport: true,
  flushPane: true,
};

export async function loader({ request }: Route.LoaderArgs) { return loadCalendarData(request); }

export async function action({ request }: Route.ActionArgs) { return submitCalendarAction(request); }

// The window the screen's data was read for, so shouldRevalidate (which never
// sees loader data) can tell whether a new range is already in hand.
let loadedWindow: { timezone: string; startIso: string; endIso: string } | null = null;

export function rememberLoadedWindow(data: Pick<LoaderData, "timezone" | "fetchStartIso" | "fetchEndIso"> | null) {
  loadedWindow = data && { timezone: data.timezone, startIso: data.fetchStartIso, endIso: data.fetchEndIso };
}

const RANGE_PARAMS = ["view", "anchor", "weekStart"];

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: {
  currentUrl: URL;
  nextUrl: URL;
  formMethod?: string;
  defaultShouldRevalidate: boolean;
}) {
  if (formMethod && formMethod.toUpperCase() !== "GET") return defaultShouldRevalidate;
  if (currentUrl.href === nextUrl.href) return defaultShouldRevalidate;
  if (currentUrl.pathname !== nextUrl.pathname) return defaultShouldRevalidate;
  const cur = new URLSearchParams(currentUrl.search);
  const next = new URLSearchParams(nextUrl.search);
  const anchorOf = (p: URLSearchParams) => p.get("anchor") ?? p.get("weekStart");
  const sameAnchor = anchorOf(cur) === anchorOf(next);
  const covered = loadedWindow !== null && loadedWindowCovers(loadedWindow, next);
  for (const key of RANGE_PARAMS) {
    cur.delete(key);
    next.delete(key);
  }
  cur.sort();
  next.sort();
  if (cur.toString() !== next.toString()) return defaultShouldRevalidate;
  return sameAnchor || covered ? false : defaultShouldRevalidate;
}

// After paging inside the loaded window, quietly re-read around the new anchor
// so the next page is in hand too. Long enough that a run of clicks costs one read.
const RECENTRE_DELAY_MS = 600;

export function useRecentreLoadedWindow(data: LoaderData) {
  const [searchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const anchor = searchParams.get("anchor") ?? searchParams.get("weekStart");
  useEffect(() => {
    rememberLoadedWindow(data);
  }, [data]);
  useEffect(() => {
    const wanted = fetchWindow(data.timezone, parseAnchor(anchor)).start.toISOString();
    if (wanted === data.fetchStartIso) return;
    const timer = setTimeout(() => void revalidator.revalidate(), RECENTRE_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, data.timezone, data.fetchStartIso]);
}

export default function CalendarPage() {
  const data = useLoaderData<typeof loader>() as LoaderData;
  useRecentreLoadedWindow(data);
  return (
    <PendingSubmissionsProvider>
      <CalendarScreen data={data} />
    </PendingSubmissionsProvider>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar.                                                           */
/* ------------------------------------------------------------------ */


// One screen, three views, toggleable colored layers. Scheduling and timesheet
// are reachable from the Create menu (they reuse the existing Schedule/Timesheet
// UIs); day-to-day browsing is the layered grid. Deep links from the old tabs
// (?tab=schedule|timesheet) translate to the matching mode/layer.

// The Google calendar-link callback redirects back to /calendar with a one-shot
// result param. Nothing else surfaced these, so a partial-scope grant used to
// fail silently — the account just showed a sync error later. Map each code to
// a message and toast it once on mount.
const CAL_LINK_ERROR_MESSAGES: Record<string, string> = {
  calendar_scope_denied:
    "Calendar access wasn't granted. Reconnect the account and allow the Calendar permission.",
  no_refresh_token:
    "Google didn't grant offline access. Reconnect the account and choose Allow when prompted.",
  auth_failed: "Couldn't connect that Google account. Please try again.",
  state_mismatch: "Couldn't connect that Google account. Please try again.",
  token_exchange_failed: "Couldn't connect that Google account. Please try again.",
  no_email: "Couldn't read that Google account's email. Please try again.",
};

function CalendarScreen({ data }: { data: LoaderData }) {
  const { panel } = useOsChrome();
  const revalidator = useRevalidator();
  const refresh = () => revalidator.revalidate();
  useRefreshOnFocus(refresh);
  useEffect(() => whenIdle(() => void preloadCalendarOverlays()), []);
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const { confirm } = useDialog();

  // Announce the outcome of a Google calendar-link attempt, then strip the
  // one-shot params via history (not setSearchParams, which would re-run the
  // heavy calendar loader just to clean the URL). Mount-only: the callback
  // lands here with a fresh navigation.
  useEffect(() => {
    const linked = searchParams.get("calendar_linked");
    const errorCode = searchParams.get("calendar_link_error");
    if (!linked && !errorCode) return;
    if (errorCode) {
      toast.error(
        CAL_LINK_ERROR_MESSAGES[errorCode] ??
          "Couldn't connect that Google account. Please try again.",
        { duration: 8000 },
      );
    } else if (linked) {
      toast.success("Google account connected.");
    }
    const next = new URLSearchParams(searchParams);
    next.delete("calendar_linked");
    next.delete("calendar_link_error");
    const qs = next.toString();
    window.history.replaceState(
      null,
      "",
      qs ? `${window.location.pathname}?${qs}` : window.location.pathname,
    );
    // Mount-only: these are consumed once, on the redirect back from Google.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const linkedSettingsSection = settingsSectionParam(searchParams.get("settings"));
  const [settingsOpen, setSettingsOpen] = useState(linkedSettingsSection !== null);

  const [roleColors, setRoleColors] = usePersistedState<Record<string, string>>(
    CALENDAR_ROLE_COLORS_KEY,
    {},
    isPlainObject,
  );
  const [hoveredRoleKey, setHoveredRoleKey] = useState<string | null>(null);
  const setRoleColor = (roleKey: string, hex: string) => setRoleColors((prev) => ({ ...prev, [roleKey]: hex }));

  const [hoursScope, changeHoursScope] = usePersistedState<TimesheetHoursScope>(
    CALENDAR_HOURS_SCOPE_KEY,
    "period",
    isHoursScope,
    hoursScopeCodec,
  );

  const [layers, setLayers] = usePersistedState<LayerVisibility>(
    CALENDAR_LAYERS_KEY,
    DEFAULT_LAYER_VISIBILITY,
    isLayerVisibility,
    layersCodec,
  );
  const setLayer = (key: keyof LayerVisibility, value: boolean) =>
    setLayers((p) => (p[key] === value ? p : { ...p, [key]: value }));

  const [excludedRoleKeys, setExcludedRoleKeys] = useState<Set<string>>(new Set());
  const toggleRoleKey = (key: string) =>
    setExcludedRoleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const [hiddenCals, setHiddenCals] = usePersistedState<Set<string>>(
    CALENDAR_HIDDEN_CALS_KEY,
    new Set(),
    (v): v is Set<string> => v instanceof Set,
    stringSetCodec,
  );
  const toggleHiddenCal = (id: string) =>
    setHiddenCals((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createModalSlot, setCreateModalSlot] = useState<{ startLocal: string; endLocal: string } | null>(null);
  // Guests the modal opens with — the sidebar's "Meet with" seeds one person,
  // a project's "Schedule meeting" seeds its whole group.
  const [createModalUsers, setCreateModalUsers] = useState<string[]>([]);
  const [createModalGroups, setCreateModalGroups] = useState<string[]>([]);
  const participants = useParticipantOptions(data.hasDirectory, createModalOpen);
  // Every create path (grid drag, New button, project deep link) lands here.
  // Passing no slot opens the modal on its own defaults.
  const openCreateModal = (
    startLocal?: string,
    endLocal?: string,
    userIds: string[] = [],
    groupIds: string[] = [],
  ) => {
    setCreateModalSlot(startLocal && endLocal ? { startLocal, endLocal } : null);
    setCreateModalUsers(userIds);
    setCreateModalGroups(groupIds);
    setCreateModalOpen(true);
  };

  // Deep link from a project's "Schedule meeting": open the create modal
  // preselected with that project's group. Mount-only; strip the params via
  // history (like the calendar_linked cleanup above) so a refresh or Back
  // doesn't reopen it, and without re-running the heavy calendar loader.
  useEffect(() => {
    if (searchParams.get("compose") !== "meeting") return;
    const projectId = searchParams.get("project");
    const inviteIds = (searchParams.get("invite") ?? "").split(",").filter(Boolean);
    if (inviteIds.length > 0) {
      openCreateModal(undefined, undefined, inviteIds);
    } else if (projectId && data.hasDirectory) {
      void fetchParticipantOptions()
        .then((options) => options.groups.filter((g) => g.projectId === projectId).map((g) => g.id))
        .catch(() => [])
        .then((groupIds) => openCreateModal(undefined, undefined, [], groupIds));
    } else {
      openCreateModal();
    }
    const next = new URLSearchParams(searchParams);
    next.delete("compose");
    next.delete("project");
    next.delete("invite");
    const qs = next.toString();
    window.history.replaceState(
      null,
      "",
      qs ? `${window.location.pathname}?${qs}` : window.location.pathname,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [searchAnchor, setSearchAnchor] = useState<DOMRect | null>(null);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  // A DALI meeting handed off from the edit popover to the full editor.
  const [editMeetingId, setEditMeetingId] = useState<string | null>(null);
  // The tentative block drawn on the grid while a create composer is open, so a
  // dragged-out event stays visible (and tracks the composer's time edits)
  // instead of vanishing the moment the popover appears.
  const [createSel, setCreateSel] = useState<{ dayIdx: number; startHour: number; endHour: number } | null>(null);
  // While EDITING an event, overrides that event's time on the grid so the block
  // resizes/moves live as the composer's start/end change — before saving.
  // key is `g:<eventId>` (Google) or `b:<manualBlockId>` (in-app block).
  const [draftEdit, setDraftEdit] = useState<{ key: string; startIso: string; endIso: string } | null>(null);
  const closeComposer = () => {
    setComposer(null);
    setCreateSel(null);
    setDraftEdit(null);
  };
  // Writes go out as keyed fetchers so the grid can draw them while they are in
  // flight (see applyPending) and so a form that closed on submit still has its
  // failure reported (useBackgroundSubmissionToasts).
  const sendBackground = useSubmitBackground();
  const pendingStore = usePendingSubmissions();
  const submitBackground = (intent: string, id: string, fields: Record<string, string>) =>
    sendBackground(intent, { intent, ...fields }, { id });
  const describeSuccess = useCallback(
    (intent: string, fields: Record<string, string>) => {
      if (intent !== "event-delete") return null;
      const meeting = data.externalEvents.find((e) => e.eventId === fields.eventId)?.meeting;
      if (isTrackedMeeting(meeting)) return "Stopped tracking.";
      return meeting?.canInvite ? "Meeting cancelled." : "Event deleted.";
    },
    [data.externalEvents],
  );
  useBackgroundSubmissionToasts(describeSuccess);
  // The wall-clock Y/M/D a drag lands on: the target day column when the move
  // crossed to another date, else the item's own start day. dayIdx columns are
  // UTC-midnight anchored, so their calendar date reads off the UTC fields.
  const dropYmd = (fallbackIso: string, dayIdx?: number) => {
    const col = dayIdx != null ? days[dayIdx] : undefined;
    if (col)
      return { year: col.dateUtc.getUTCFullYear(), month: col.dateUtc.getUTCMonth() + 1, day: col.dateUtc.getUTCDate() };
    return getZonedYMD(new Date(fallbackIso), data.timezone);
  };
  // Drag-move/resize of a writable event → patch just its time (new day when the
  // move crossed columns, new hours), in the display timezone. A stray drag
  // would silently reschedule a real event, so the block holds at the drop
  // while the user confirms, and snaps back on cancel.
  const moveEvent = async (e: ExternalEventDTO, startHour: number, endHour: number, dayIdx?: number) => {
    if (!e.eventId || !e.linkId) return;
    const { year, month, day } = dropYmd(e.startIso, dayIdx);
    const toIso = (h: number) => {
      const mins = Math.round(h * 60);
      return zonedWallTimeUtc(year, month, day, Math.floor(mins / 60), mins % 60, data.timezone).toISOString();
    };
    const startIso = toIso(startHour);
    const endIso = toIso(endHour);
    const hold = pendingStore.register({
      id: newPendingId("move-hold"),
      fields: { intent: "event-move", eventId: e.eventId, startIso, endIso },
    });
    const dateLabel = new Date(startIso).toLocaleDateString(undefined, {
      timeZone: data.timezone,
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    const ok = await confirm({
      title: "Change event time?",
      description: `${e.title || "Untitled event"} will move to ${dateLabel}, ${formatHourMinute(startHour)} to ${formatHourMinute(endHour)}.`,
      confirmLabel: "Change time",
    });
    if (!ok) {
      hold();
      return;
    }
    submitBackground("event-move", e.eventId, {
      destination: `${e.linkId}:${e.calendarId ?? "primary"}`,
      eventId: e.eventId,
      recurringEventId: e.recurringEventId ?? "",
      iCalUID: e.iCalUID ?? "",
      startIso,
      endIso,
      timeZone: data.timezone,
    });
    hold();
  };
  // Detail-popover Duplicate: open the composer in create mode, prefilled from
  // the event (a fresh event — identity fields are dropped).
  const duplicateEvent = (e: ExternalEventDTO, anchor?: DOMRect) =>
    setComposer({ mode: "create", anchor, seed: e });
  // Detail-popover Delete. Recurring events need the this/following/all scope
  // prompt, so route those through the composer; one-offs delete straight away.
  const deleteEvent = (e: ExternalEventDTO) => {
    if (!e.eventId || !e.linkId) return;
    if (e.recurringEventId) {
      setComposer({ mode: "edit", event: e });
      return;
    }
    submitBackground("event-delete", e.eventId, {
      destination: `${e.linkId}:${e.calendarId ?? "primary"}`,
      eventId: e.eventId,
      scope: "this",
      recurringEventId: "",
      iCalUID: e.iCalUID ?? "",
      originalStartIso: e.startIso ?? "",
    });
  };
  // The grid's timesheet slot. In timesheet mode the grid logs hours directly:
  // clicking a logged block edits it, and dragging out an empty slot creates an
  // entry with no event behind it. With the timesheet layer off, dragging opens
  // the event modal instead and this slot is only ever the editor.
  type TimesheetSelection = { dayIdx: number; startHour: number; endHour: number; startLocal: string; endLocal: string } & (
    | { mode: "edit"; entry: TimeEntryDTO }
    | { mode: "create" }
  );
  const [timesheetSel, setTimesheetSel] = useState<TimesheetSelection | null>(null);
  // The Log hours button's dialog. Separate from timesheetSel because it has no
  // grid slot: it carries only the times its form opens on.
  const [logHours, setLogHours] = useState<{ startLocal: string; endLocal: string } | null>(null);

  // Derived on the client, not read off the loader. The window maths is shared
  // with the server (lib/view-window.ts), so switching month / week / day
  // repaints from data already in hand instead of waiting for a round-trip that
  // goes out to Google.
  const {
    view,
    rangeStart,
    rangeEnd,
    weekStartIso,
    days,
    focusDate,
    anchorMonth,
    rangeLabel,
    changeView,
    navigate,
    goToday,
    goToDay,
  } = useCalendarView(data.timezone);
  const rangeStartIso = rangeStart.toISOString();
  const rangeEndIso = rangeEnd.toISOString();

  // Slide the grid toward the direction of travel when the visible range
  // changes. Animated with the Web Animations API on the existing node (no
  // keyed remount), so the week grid's scroll position survives the hop.
  const gridSectionRef = useRef<HTMLElement | null>(null);
  const prevRangeRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevRangeRef.current;
    prevRangeRef.current = rangeStartIso;
    if (prev == null || prev === rangeStartIso) return;
    const el = gridSectionRef.current;
    if (!el || typeof el.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dir = rangeStartIso > prev ? 1 : -1;
    el.animate(
      [
        { transform: `translateX(${dir * 28}px)`, opacity: 0.35 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
  }, [rangeStartIso]);

  // On mobile, default to "day" view so the single-column layout is usable
  // without horizontal scrolling through a compressed 7-day week grid.
  const isMobile = useIsMobile();
  useEffect(() => {
    if (isMobile && view === "week") changeView("day");
  // Only run when isMobile first becomes true (post-mount). Don't chase every
  // view change the user makes — they should be able to switch back to week.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile]);

  // Keyboard nav (Google-Calendar style): D/W/M switch view, T jumps to today,
  // ←/→ page. Only in browse mode, never while a dialog is open or while typing
  // into a field. Modifier chords are left for the browser/OS.
  const anyModalOpen =
    Boolean(composer) ||
    Boolean(timesheetSel) ||
    Boolean(logHours) ||
    createModalOpen ||
    Boolean(searchAnchor);
  useEffect(() => {
    if (anyModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      switch (e.key.toLowerCase()) {
        case "d": changeView("day"); break;
        case "w": changeView("week"); break;
        case "m": changeView("month"); break;
        case "a": changeView("agenda"); break;
        case "t": goToday(); break;
        case "arrowleft": navigate(-1); break;
        case "arrowright": navigate(1); break;
        default: return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // changeView/goToday/navigate close over view + focusDate (derived from
    // rangeStartIso); re-bind when the visible range or view changes.
  }, [anyModalOpen, view, rangeStartIso]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the grid draws is the loader's data with every write still in flight
  // laid over it: router fetchers, the meeting writes that go through plain
  // fetch(), and the composer's edit-in-progress (draftEdit, last so it wins).
  // Each disappears on its own once fresh data lands or the write fails.
  const fetchers = useFetchers();
  const rangeLoading = isRangeLoading(useNavigation(), useLocation());
  const draftPending: PendingSubmission[] =
    draftEdit?.key.startsWith("g:")
      ? [
          {
            id: "draft",
            fields: {
              intent: "event-move",
              eventId: draftEdit.key.slice(2),
              startIso: draftEdit.startIso,
              endIso: draftEdit.endIso,
            },
          },
        ]
      : [];
  const destinationColors: Record<string, string | null> = {};
  for (const link of data.calendarLinks)
    for (const sub of link.subCalendars ?? []) destinationColors[`${link.id}:${sub.id}`] = sub.color;
  const layerData: LoaderData = applyPending(
    data,
    [...pendingFromFetchers(fetchers), ...pendingStore.pending, ...draftPending],
    { destinationColors },
  );

  // Hours logged against something the event layer already draws — a meeting,
  // or an event marked as work. Those annotate their source block with a role
  // accent rather than drawing a second block on top of it, so there's one
  // block, and one click target, per thing.
  const loggedSources = buildLoggedSourceIndex(layerData, excludedRoleKeys, roleColors);

  // "View timesheet" is a way of *looking* at the grid, not another overlay:
  // it answers "what did I work on", so an ordinary calendar event — a class, a
  // dentist appointment, a meeting nobody logged — has no place on it. What
  // stays is the logged entries themselves and the events those hours were
  // logged against, which keep drawing here (wearing their role accent) so the
  // one block is still the event's own click target.
  // Converged first, so a copy of one event on a second account can't draw a
  // second block here that the Calendar doesn't draw; the accents that come
  // back are the group's hours rebased onto the copy that wins.
  const workOnly = layers.logged;
  const timesheet = workOnly
    ? workEventsOnly(layerData, loggedSources.byEvent, hiddenCals)
    : null;
  const eventData = timesheet?.data ?? layerData;

  const layerMaps: Record<number, EventBlock[]>[] = [];
  if (layers.external)
    layerMaps.push(
      buildExternalLayer(
        eventData,
        days,
        hiddenCals,
        (e, anchor) => setComposer({ mode: "edit", event: e, anchor }),
        moveEvent,
        duplicateEvent,
        deleteEvent,
        timesheet?.accents,
      ),
    );
  // All-day events render in the grid's all-day band.
  const allDayByDay: Record<number, AllDayBlock[]> = {};
  const allDayItems = buildAllDayItems(eventData, days, hiddenCals);
  for (const [idx, evs] of Object.entries(allDayItems)) {
    allDayByDay[Number(idx)] = evs.map((e) => ({
      label: e.title,
      color: e.color,
      unanswered: e.rsvp === "Pending",
      onClick:
        e.writable && e.eventId
          ? (ev) => setComposer({ mode: "edit", event: e, anchor: ev.currentTarget.getBoundingClientRect() })
          : undefined,
    }));
  }
  if (layers.logged)
    layerMaps.push(
      buildLoggedTimeLayer(layerData, days, {
        excludedRoleKeys,
        // Suppress the duplicate block for entries the event layer is already
        // drawing (meetings, and events marked as work) — otherwise the logged
        // block lands on top of the event's own block and swallows the click,
        // leaving no way to open the event and edit its details. Those blocks
        // carry a role accent instead. With the event layer off there is
        // nothing underneath, so the logged block is still needed.
        roleColors,
        suppressSourced: {
          // A meeting's own calendar event isn't marked as work, so in
          // timesheet view it's filtered off the grid — nothing is left to
          // carry the accent, and the entry has to draw its own block or the
          // hours vanish from the one view that exists to show them.
          meetings: !workOnly && layers.external,
          events: layers.external,
        },
        onEntryClick: (t, startIso, endIso) => {
          if (t.id.startsWith("pending:")) return;
          const { dayIdx, startHour, endHour } = toGridRange(days, data.timezone, startIso, endIso);
          const day = days[dayIdx];
          if (!day) return;
          setTimesheetSel({
            mode: "edit",
            entry: t,
            dayIdx,
            startHour,
            endHour,
            startLocal: dayHourToLocal(day.dateUtc, startHour),
            endLocal: dayHourToLocal(day.dateUtc, endHour),
          });
        },
      }),
    );
  // Month & agenda have no all-day band, so fold all-day events into the shared
  // EventBlock map there as full-width chips / "All day" rows. Week/day show them
  // in the dedicated band (allDayByDay) instead — don't double them up.
  if (layers.external && (view === "month" || view === "agenda"))
    layerMaps.push(
      buildAllDayLayer(eventData, days, hiddenCals, (e, anchor) =>
        setComposer({ mode: "edit", event: e, anchor }),
      ),
    );
  const eventsByDay = highlightRole(mergeLayers(...layerMaps), layers.logged ? hoveredRoleKey : null);

  // Keep the grid in step with the composer's time edits. Creating → a tentative
  // block (createSel); editing → override the real event's time (draftEdit) so
  // its block resizes/moves live. All-day or empty draft drops the live preview.
  const syncDraft = (startIso: string, endIso: string, isAllDay: boolean) => {
    if (!composer) return;
    if (composer.mode === "edit") {
      const ev = composer.event;
      const key = ev.eventId ? `g:${ev.eventId}` : ev.manualBlockId ? `b:${ev.manualBlockId}` : null;
      if (!key || isAllDay || !startIso || !endIso) {
        setDraftEdit((p) => (p ? null : p));
        return;
      }
      setDraftEdit((p) =>
        p && p.key === key && p.startIso === startIso && p.endIso === endIso ? p : { key, startIso, endIso },
      );
      return;
    }
    // Create mode → tentative selection block.
    if (isAllDay || !startIso || !endIso) {
      setCreateSel(null);
      return;
    }
    const { dayIdx, startHour, endHour } = toGridRange(days, data.timezone, startIso, endIso);
    if (dayIdx < 0 || dayIdx >= days.length) {
      setCreateSel((p) => (p ? null : p));
      return;
    }
    setCreateSel((p) =>
      p && p.dayIdx === dayIdx && p.startHour === startHour && p.endHour === endHour
        ? p
        : { dayIdx, startHour, endHour },
    );
  };

  // Logged-time summary: hours per role over the rail's chosen scope — the
  // visible Sun–Sat week, or the pay period that week belongs to (which matches
  // the Timesheet grid's period bounds).
  const { startDayUtc, endDayUtc } = timesheetWeekBounds(weekStartIso, data.timezone);
  const scopedEntries = entriesInHoursScope(layerData.timeEntries, hoursScope, weekStartIso, data.timezone);
  const rangeEndMs = rangeEnd.getTime();
  const drawnEntries = layerData.timeEntries.filter((t) => {
    const start = new Date(timeEntryRange(t, data.timezone).startIso).getTime();
    return start >= rangeStart.getTime() && start < rangeEndMs;
  });
  const roleBuckets = computeRoleBuckets(layerData, scopedEntries, drawnEntries);
  // Scoped hours per role, for the sidebar's role list.
  const roleHours = Object.fromEntries(roleBuckets.map((b) => [b.key, b.hours]));
  const hoursRangeLabel =
    hoursScope === "week"
      ? formatDayRange(startDayUtc, endDayUtc)
      : formatPayPeriod(payPeriodFor(startDayUtc), data.timezone);

  // In timesheet mode the grid logs hours, so the create paths land on the
  // timesheet popover instead of the event modal — an entry with no event
  // behind it, which is the whole point of logging straight onto the grid.
  // The popover anchors to a slot, so it needs a view that draws one; month and
  // agenda keep the event modal.
  const timesheetCreateMode = layers.logged && (view === "week" || view === "day");

  const linkedEvent =
    timesheetSel?.mode === "edit" ? linkedEventFor(timesheetSel.entry, data.externalEvents) : null;

  // A sensible default slot for the Add button, which has no drag to seed it:
  // today if it's in range, else the first visible day, 9am for the user's
  // default duration.
  const defaultSlot = () => {
    const nowKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: data.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const found = days.findIndex((d) => ymdUtc(d.dateUtc) === nowKey);
    const dayIdx = found >= 0 ? found : 0;
    const day = days[dayIdx];
    if (!day) return null;
    const endHour = 9 + data.defaultEventDurationMin / 60;
    return {
      dayIdx,
      startHour: 9,
      endHour,
      startLocal: dayHourToLocal(day.dateUtc, 9),
      endLocal: dayHourToLocal(day.dateUtc, endHour),
    };
  };

  // Every create path funnels through here: grid drag, and the Add button
  // (which passes no slot and falls back to the default one).
  const startCreate = (slot?: { dayIdx: number; startHour: number; endHour: number; startLocal: string; endLocal: string }) => {
    if (!timesheetCreateMode) {
      openCreateModal(slot?.startLocal, slot?.endLocal);
      return;
    }
    // A drag names its own slot, so its form belongs on that slot — the popover
    // is anchored to the block you just drew. The button names none: pinning
    // its form to a default slot put the dialog somewhere the user never
    // pointed at (and drew a phantom selection on the grid), so it opens
    // centered instead.
    if (slot) {
      setTimesheetSel({ mode: "create", ...slot });
      return;
    }
    const resolved = defaultSlot();
    if (!resolved) return;
    setLogHours({ startLocal: resolved.startLocal, endLocal: resolved.endLocal });
  };

  const navBtn =
    "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";
  const iconToolBtn =
    "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm font-medium text-foreground hover:bg-muted";
  // Calendars, classes and working hours are all "how this page is set up",
  // so they share one pill and one dialog rather than a row of them.
  const iconPill =
    "inline-flex h-9 w-9 items-center justify-center rounded-full border border-os-accent/35 bg-os-accent/10 text-os-accent transition-colors hover:bg-os-accent/20";

  return (
    <div className="flex w-full min-h-0 flex-1 flex-col gap-3">
      {data.googleHidden && (
        <div className="shrink-0 rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
          Google calendar events are hidden while you are impersonating this member. Meetings,
          attendance and logged time are shown as normal.
        </div>
      )}
      {/* The date navigator belongs to the grid. Availability has no date at
          all, and Timesheet brings its own pay-period navigator, so neither
          wants this row above it. */}
      <header className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button type="button" className={navBtn} onClick={() => navigate(-1)} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goToday}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            Today
          </button>
          <button type="button" className={navBtn} onClick={() => navigate(1)} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <h1 className="font-heading text-xl font-semibold text-foreground">{rangeLabel}</h1>
        {rangeLoading && (
          <Loader2
            role="status"
            aria-label="Loading calendar"
            className="h-4 w-4 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
        )}

        <div data-testid="calendar-toolbar" className="ml-auto flex items-center gap-2 max-md:flex-wrap">
          <>

              {/* What the grid *is*, where the view switcher used to sit. The
                  view (month/week/day/agenda) moved to the rail, above the
                  mini-month, since both answer "which dates am I looking at". */}
              <SegmentedTabButtons
                size="toolbar"
                label="Grid mode"
                items={[
                  {
                    label: "Calendar",
                    icon: CalendarDays,
                    active: !layers.logged,
                    onClick: () => setLayer("logged", false),
                  },
                  {
                    label: "Timesheet",
                    icon: Clock3,
                    active: layers.logged,
                    onClick: () => setLayer("logged", true),
                  },
                ]}
              />

              <SearchEventsButton
                open={Boolean(searchAnchor)}
                onToggle={setSearchAnchor}
                shortcutEnabled={!anyModalOpen && !settingsOpen && !editMeetingId}
                className={iconPill}
              />
              <Tooltip content={ROOM_BOOKING_NAV_ITEM.label}>
                <Link
                  to={ROOM_BOOKING_NAV_ITEM.href}
                  className={iconPill}
                  aria-label={ROOM_BOOKING_NAV_ITEM.label}
                >
                  <ROOM_BOOKING_NAV_ITEM.icon className="h-4 w-4" />
                </Link>
              </Tooltip>
              <Tooltip content="Calendars, classes and working hours">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className={iconPill}
                  aria-label="Calendar settings"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </Tooltip>

              <button type="button" onClick={() => startCreate()} className={ADD_EVENT_BTN}>
                <Plus className="h-4 w-4 stroke-[3]" />
                {timesheetCreateMode ? "Log hours" : "Add event"}
              </button>
            </>
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 gap-5 max-md:min-h-[22rem]">
          <CalendarSidebar
            data={data}
            focusDate={focusDate}
            onPickDate={goToDay}
            hiddenCals={hiddenCals}
            toggleHiddenCal={toggleHiddenCal}
            layers={layers}
            view={view}
            onChangeView={changeView}
            myRoles={data.myRoles}
            roleColors={roleColors}
            roleHours={roleHours}
            hoursScope={hoursScope}
            onChangeHoursScope={changeHoursScope}
            hoursRangeLabel={hoursRangeLabel}
            setRoleColor={setRoleColor}
            onHoverRole={setHoveredRoleKey}
            users={participants.users}
            groups={participants.groups}
            onMeetWith={(userId) => openCreateModal(undefined, undefined, [userId])}
            onMeetWithGroup={(groupId) => openCreateModal(undefined, undefined, [], [groupId])}
          />
          {/* No card around the grid — the hour rules and day rules are the
              only structure it needs, the way Google's week view reads.
              overflow-x-auto lets the min-w-[640px] WeekGrid scroll rather
              than compress on narrow viewports. */}
          <section
            ref={gridSectionRef}
            aria-busy={rangeLoading}
            className={cn(
              "flex min-w-0 flex-1 flex-col transition-opacity md:min-h-0 overflow-x-auto",
              rangeLoading && "opacity-60",
            )}
          >
              {view === "agenda" ? (
                <AgendaView
                  days={days}
                  eventsByDay={eventsByDay}
                  timezone={data.timezone}
                  onSelectDay={goToDay}
                />
              ) : view === "month" ? (
                <MonthGrid
                  days={days}
                  eventsByDay={eventsByDay}
                  anchorMonth={anchorMonth}
                  timezone={data.timezone}
                  onSelectDay={goToDay}
                  markPayPeriodBounds={layers.logged}
                />
              ) : (
                <WeekGrid
                  fillAndScroll
                  clean
                  fitWidth={isMobile && view === "day"}
                  days={days}
                  timezone={data.timezone}
                  clickDurationHours={data.defaultEventDurationMin / 60}
                  markPayPeriodBounds={layers.logged}
                  backgroundLayer={(dayIdx) =>
                    layers.workingHours
                      ? workingHoursStripeLayer(data.workingHours, days[dayIdx].dayOfWeek, {
                          enabled: data.hasPersistedWorkingHours,
                        })
                      : null
                  }
                  eventsByDay={eventsByDay}
                  allDayByDay={allDayByDay}
                  onDayPointerSelect={(dayIdx, startHour, endHour) => {
                    const day = days[dayIdx];
                    if (!day) return;
                    startCreate({
                      dayIdx,
                      startHour,
                      endHour,
                      startLocal: dayHourToLocal(day.dateUtc, startHour),
                      endLocal: dayHourToLocal(day.dateUtc, endHour),
                    });
                  }}
                  selection={
                    timesheetSel
                      ? {
                          dayIdx: timesheetSel.dayIdx,
                          startHour: timesheetSel.startHour,
                          endHour: timesheetSel.endHour,
                          color:
                            timesheetSel.mode === "edit"
                              ? (roleColors[timeEntryRoleKey(timesheetSel.entry)] ?? roleColor(timeEntryRoleKey(timesheetSel.entry)).dot)
                              : undefined,
                        }
                      : createSel
                  }
                  selectionPopover={
                    timesheetSel
                      ? () =>
                          timesheetSel.mode === "create" ? (
                            <TimesheetDragPopover
                              startLocal={timesheetSel.startLocal}
                              endLocal={timesheetSel.endLocal}
                              myRoles={data.myRoles}
                              onClose={() => setTimesheetSel(null)}
                            />
                          ) : (
                            <TimesheetEditPopover
                              entry={timesheetSel.entry}
                              startLocal={timesheetSel.startLocal}
                              endLocal={timesheetSel.endLocal}
                              myRoles={data.myRoles}
                              linkedEvent={linkedEvent}
                              linkedEventCalendar={
                                linkedEvent?.calendarId
                                  ? calendarLabels(data).get(linkedEvent.calendarId)
                                  : undefined
                              }
                              timezone={data.timezone}
                              onClose={() => setTimesheetSel(null)}
                            />
                          )
                      : undefined
                  }
                  onSelectionDismiss={() => setTimesheetSel(null)}
                  // Only the timesheet selection resizes — both its popovers
                  // follow startLocal/endLocal live. The crud create preview
                  // (createSel) is a static hint driven by the composer.
                  onSelectionResize={
                    timesheetSel
                      ? (startHour, endHour) =>
                          setTimesheetSel((prev) => {
                            if (!prev) return prev;
                            const day = days[prev.dayIdx];
                            if (!day) return prev;
                            return {
                              ...prev,
                              startHour,
                              endHour,
                              startLocal: dayHourToLocal(day.dateUtc, startHour),
                              endLocal: dayHourToLocal(day.dateUtc, endHour),
                            };
                          })
                      : undefined
                  }
                />
              )}
          </section>
        </div>
      {logHours && (
        <LogHoursDialog
          startLocal={logHours.startLocal}
          endLocal={logHours.endLocal}
          myRoles={data.myRoles}
          onClose={() => setLogHours(null)}
        />
      )}
      <Suspense fallback={null}>
        {composer && (
          <EventComposer
            data={data}
            state={composer}
            onClose={closeComposer}
            onDraftChange={syncDraft}
            onOpenMeetingEditor={(id) => {
              closeComposer();
              setEditMeetingId(id);
            }}
          />
        )}
        {editMeetingId && (
          <EditMeetingModal meetingId={editMeetingId} onClose={() => setEditMeetingId(null)} />
        )}
        {searchAnchor && (
          <CalendarSearchBar
            anchor={searchAnchor}
            rangeStartIso={rangeStartIso}
            rangeEndIso={rangeEndIso}
            timezone={data.timezone}
            onClose={() => setSearchAnchor(null)}
            onSelect={(hit) => {
              // Jump to the event's day in the viewer's timezone — an evening ET
              // event is the next UTC day, so navigate by the zoned Y-M-D, not the
              // raw instant.
              const { year, month, day } = getZonedYMD(new Date(hit.startIso), data.timezone);
              goToDay(new Date(Date.UTC(year, month - 1, day)));
              setSearchAnchor(null);
            }}
          />
        )}
        {settingsOpen && (
          <CalendarSettingsModal
            data={data}
            hiddenCals={hiddenCals}
            toggleHiddenCal={toggleHiddenCal}
            initialSection={linkedSettingsSection ?? undefined}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {createModalOpen && (
          <CreateEventModal
            data={{ ...data, weekStartIso, ...participants }}
            startLocal={createModalSlot?.startLocal}
            endLocal={createModalSlot?.endLocal}
            initialUserIds={createModalUsers}
            initialGroupIds={createModalGroups}
            onClose={() => {
              setCreateModalOpen(false);
              setCreateModalSlot(null);
              setCreateModalUsers([]);
              setCreateModalGroups([]);
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
