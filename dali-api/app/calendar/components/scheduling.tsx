import { SkeletonRows } from "~/components/ui/Skeleton";
import { buttonClasses } from "~/components/ui/Button";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Mail, RefreshCw, Search, UsersRound, X } from "lucide-react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useRole,
  FloatingPortal,
} from "@floating-ui/react";
import { PersonLabel } from "~/components/ui/PersonPicker";
import { usePanelClass } from "~/components/ui/floating/os-styles";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { formatDateRange, formatTimeOnly, fullName } from "~/lib/display";
import type { RsvpStatus } from "~/calendar/lib/types";
import { isGuestEmail } from "~/calendar/lib/guest-emails";
import {
  HOURS, HOUR_PX, SNAP_HOURS,
  availabilityTint, dayHourToLocal, shiftWeekParam,
} from "~/calendar/lib/event-block";
import {
  WeekGrid, BlockBlock, useRefreshOnFocus, workingHoursStripeLayer,
} from "~/calendar/components/WeekGrid";
import { AvailabilityProbe } from "~/calendar/components/AvailabilityProbe";
import type { AvailabilityNames } from "~/calendar/components/AvailabilityNamesList";
import { BestTimes, MAX_LENGTH, MIN_LENGTH } from "~/calendar/components/BestTimes";
import { WhoIsFree, type PeopleAt, type Person } from "~/calendar/components/WhoIsFree";
import { isoToZonedLocal, zonedLocalToIso } from "~/calendar/lib/composer-fields";
import { buildGridDays } from "~/calendar/lib/layers";
import { getZonedHourFraction, zonedDayStartUtc, zonedWallTimeUtc } from "~/lib/timezone";
import { DIRECTORY_STATUS_LINE, type DirectoryStatus } from "~/calendar/lib/participant-options";
import { findOptimalSlots, type RankedSlot } from "~/calendar/lib/optimal-times";
import { slotStatus } from "~/calendar/lib/slot-availability";
import { type GroupOption, type UserOption, type GroupAvailResponse, type WhDay, type EventBlock } from "~/calendar/lib/types";
import { TextInput } from "~/components/ui/TextInput";
import { IconButton, IconLink } from "~/components/ui/IconButton";

export function userLabel(u: UserOption) {
  const name = fullName(u);
  return name || u.daliEmail || u.id;
}

export function WeekToolbar({
  legend,
  monthLabel,
  weekStartIso,
  onRefresh,
  refreshing,
  weekNav,
}: {
  // `color` is a Tailwind bg-* class; `swatch` is a raw CSS color for tints
  // that are computed at runtime (e.g. the availability gradient stops).
  // Unused today (not rendered in this component's JSX) — kept optional so
  // callers that don't have a color key to show (e.g. Timesheet, which uses
  // RoleFilterRow instead) don't need to pass a placeholder value.
  legend?: { color?: string; swatch?: string; label: string }[];
  monthLabel: string;
  weekStartIso: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  /**
   * Controlled week navigation. Callers that keep the week in their own state
   * rather than in `?weekStart=` (CreateEventModal) must pass this: the default
   * Link nav only moves the URL, so in a modal it would re-run the route loader
   * behind the overlay while the grid — which reads the week from a prop — sat
   * on the same seven days.
   */
  weekNav?: { onShift: (weeks: number) => void; onToday: () => void };
}) {
  // Use URL-relative resolution so "?weekStart=…" stays on /calendar instead of
  // bubbling up to the parent route (which would land on /).
  const prev = `?weekStart=${shiftWeekParam(weekStartIso, -1)}`;
  const next = `?weekStart=${shiftWeekParam(weekStartIso, 1)}`;
  const todayClass = buttonClasses("secondary", "sm");
  return (
    <div className={cn("flex items-center justify-between", "mb-5")}>
      <div className="flex items-center gap-3">
        <h2
          className={cn(
            "text-foreground",
            "text-2xl font-medium",
          )}
        >
          {monthLabel}
        </h2>
        <div className="flex items-center gap-1">
          {weekNav ? (
            <>
              <IconButton label="Previous week" icon={ChevronLeft} onClick={() => weekNav.onShift(-1)} />
              <button type="button" onClick={weekNav.onToday} className={todayClass}>
                Today
              </button>
              <IconButton label="Next week" icon={ChevronRight} onClick={() => weekNav.onShift(1)} />
            </>
          ) : (
            <>
              <IconLink label="Previous week" icon={ChevronLeft} to={prev} relative="path" preventScrollReset />
              <Link to="?" relative="path" preventScrollReset className={todayClass}>
                Today
              </Link>
              <IconLink label="Next week" icon={ChevronRight} to={next} relative="path" preventScrollReset />
            </>
          )}
          {onRefresh && (
            <IconButton
              label="Refresh availability"
              tooltip={refreshing ? "Refreshing…" : "Refresh availability"}
              icon={RefreshCw}
              iconClassName={`${refreshing ? "animate-spin" : ""}`}
              onClick={onRefresh}
              disabled={refreshing}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export type AddingMode = null | "user" | "group";

export function ParticipantPicker({
  users,
  groups,
  selectedUserIds,
  selectedGroupIds,
  onChangeUsers,
  onChangeGroups,
  usersById,
  groupsById,
  resolvedCount,
  responsesByUserId,
  guestEmails = [],
  onChangeGuestEmails,
  fixedGuestEmails = [],
  directoryStatus = "ready",
}: {
  users: UserOption[];
  groups: GroupOption[];
  selectedUserIds: string[];
  selectedGroupIds: string[];
  onChangeUsers: (ids: string[]) => void;
  onChangeGroups: (ids: string[]) => void;
  usersById: Map<string, UserOption>;
  groupsById: Map<string, GroupOption>;
  resolvedCount: number;
  // Per-guest RSVP (from the meeting's invite notifications), shown as a dot on
  // each chip when editing an existing meeting. Absent = no response yet.
  responsesByUserId?: Map<string, RsvpStatus>;
  // People with no DALI profile, invited by address. Omit the handler and the
  // picker stays members-only.
  guestEmails?: string[];
  onChangeGuestEmails?: (emails: string[]) => void;
  /** Guests the caller pre-invited (e.g. the partner in a scheduled interview) —
   *  rendered as chips with no remove button, since the caller owns the invite. */
  fixedGuestEmails?: string[];
  directoryStatus?: DirectoryStatus;
}) {
  const { fieldRadius } = useOsChrome();
  const panelClass = usePanelClass();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<Array<HTMLElement | null>>([]);

  const q = query.trim().toLowerCase();
  const filteredGroups = groups
    .filter((g) => !selectedGroupIds.includes(g.id))
    .filter((g) => (q ? g.name.toLowerCase().includes(q) : true))
    .slice(0, 20);
  const filteredUsers = users
    .filter((u) => !selectedUserIds.includes(u.id))
    .filter((u) =>
      q ? userLabel(u).toLowerCase().includes(q) || (u.daliEmail ?? "").toLowerCase().includes(q) : true,
    )
    .slice(0, 40);

  // A typed address with no member behind it can be invited as-is.
  const inviteEmail =
    onChangeGuestEmails &&
    isGuestEmail(q) &&
    !guestEmails.includes(q) &&
    !fixedGuestEmails.includes(q) &&
    !users.some((u) => u.daliEmail?.toLowerCase() === q)
      ? q
      : null;

  // One flat list (groups, then users, then a typed email) so the arrow keys
  // walk all of them and Enter can commit whatever's highlighted.
  const items: Array<
    | { kind: "group"; g: GroupOption }
    | { kind: "user"; u: UserOption }
    | { kind: "email"; email: string }
  > = [
    ...filteredGroups.map((g) => ({ kind: "group" as const, g })),
    ...filteredUsers.map((u) => ({ kind: "user" as const, u })),
    ...(inviteEmail ? [{ kind: "email" as const, email: inviteEmail }] : []),
  ];
  const firstUserIndex = filteredGroups.length;

  function add(index: number) {
    const it = items[index];
    if (!it) return;
    if (it.kind === "group") onChangeGroups([...selectedGroupIds, it.g.id]);
    else if (it.kind === "user") onChangeUsers([...selectedUserIds, it.u.id]);
    else onChangeGuestEmails?.([...guestEmails, it.email]);
    setQuery("");
    setActiveIndex(0);
    inputRef.current?.focus();
  }

  // Backspace on an empty query peels the most recently added chip — the usual
  // token-field affordance. Chips come off in reverse render order.
  function removeLast() {
    if (guestEmails.length > 0 && onChangeGuestEmails) onChangeGuestEmails(guestEmails.slice(0, -1));
    else if (selectedUserIds.length > 0) onChangeUsers(selectedUserIds.slice(0, -1));
    else if (selectedGroupIds.length > 0) onChangeGroups(selectedGroupIds.slice(0, -1));
  }

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: (o) => {
      setOpen(o);
      if (!o) setActiveIndex(null);
    },
    placement: "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ rects, elements, availableHeight }) {
          Object.assign(elements.floating.style, {
            width: `${rects.reference.width}px`,
            maxHeight: `${Math.min(availableHeight, 288)}px`,
          });
        },
      }),
    ],
  });

  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "listbox" });
  const listNav = useListNavigation(context, {
    listRef,
    activeIndex,
    onNavigate: setActiveIndex,
    // The highlight moves without pulling focus off the input.
    virtual: true,
    loop: true,
  });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    dismiss,
    role,
    listNav,
  ]);

  const chip =
    "inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground";
  // Google-style RSVP dot: green accepted, red declined, amber maybe.
  const RSVP_DOT: Record<RsvpStatus, string> = {
    Accepted: "text-os-green",
    Declined: "text-destructive",
    Tentative: "text-os-amber",
    Pending: "text-os-muted",
  };
  const listId = "participant-list";

  return (
    <>
      {/* One always-present field styled like the app's SearchInput — a leading
          glyph, hairline border, coral focus ring — with the chips living inside
          it, so adding a guest is just typing. The menu is portaled (the modal
          clips overflow) and positioned by floating-ui. */}
      <div
        ref={refs.setReference}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) e.preventDefault();
          setOpen(true);
          inputRef.current?.focus();
        }}
        className={cn(
          "flex min-h-11 cursor-text flex-wrap items-center gap-1.5 border border-os-field-edge bg-os-field px-2.5 py-1.5 text-sm transition-shadow focus-within:ring-2 focus-within:ring-ring",
          fieldRadius,
        )}
      >
        <Search className="size-icon shrink-0 text-muted-foreground" />
        {selectedGroupIds.map((gid) => {
          const g = groupsById.get(gid);
          if (!g) return null;
          return (
            <span key={`g:${gid}`} className={chip}>
              <UsersRound className="size-icon-sm" />
              {g.name}
              <button
                type="button"
                onClick={() => onChangeGroups(selectedGroupIds.filter((x) => x !== gid))}
                aria-label={`Remove ${g.name}`}
                className="opacity-60 hover:opacity-100"
              >
                <X className="size-icon-sm" />
              </button>
            </span>
          );
        })}
        {selectedUserIds.map((uid) => {
          const u = usersById.get(uid);
          if (!u) return null;
          const rsvp = responsesByUserId?.get(uid);
          return (
            <span key={`u:${uid}`} className={chip}>
              {rsvp && (
                <span
                  className={cn("text-[10px] leading-none", RSVP_DOT[rsvp])}
                  title={`RSVP: ${rsvp}`}
                  aria-label={`RSVP: ${rsvp}`}
                >
                  ●
                </span>
              )}
              {userLabel(u)}
              <button
                type="button"
                onClick={() => onChangeUsers(selectedUserIds.filter((x) => x !== uid))}
                aria-label={`Remove ${userLabel(u)}`}
                className="opacity-60 hover:opacity-100"
              >
                <X className="size-icon-sm" />
              </button>
            </span>
          );
        })}
        {fixedGuestEmails.map((email) => (
          <span key={`fe:${email}`} className={chip} title="Invited by this record, so you can't remove them here">
            <Mail className="size-icon-sm text-muted-foreground" />
            {email}
          </span>
        ))}
        {guestEmails.map((email) => (
          <span key={`e:${email}`} className={chip}>
            <Mail className="size-icon-sm text-muted-foreground" />
            {email}
            <button
              type="button"
              onClick={() => onChangeGuestEmails?.(guestEmails.filter((x) => x !== email))}
              aria-label={`Remove ${email}`}
              className="opacity-60 hover:opacity-100"
            >
              <X className="size-icon-sm" />
            </button>
          </span>
        ))}
        <TextInput
          ref={inputRef}
          variant="bare"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={
            open && activeIndex !== null ? `${listId}-${activeIndex}` : undefined
          }
          aria-autocomplete="list"
          value={query}
          placeholder={
            selectedUserIds.length + selectedGroupIds.length + guestEmails.length + fixedGuestEmails.length === 0
              ? onChangeGuestEmails
                ? "Add guests, a group, or an email"
                : "Add guests or a group"
              : ""
          }
          className="min-w-[8rem] flex-1 px-1 py-0.5 text-sm"
          {...getReferenceProps({
            onFocus: () => setOpen(true),
            onChange: (e) => {
              setQuery((e.target as HTMLInputElement).value);
              setOpen(true);
              setActiveIndex(0);
            },
            onKeyDown: (e) => {
              if (e.key === "Enter" && open && activeIndex !== null && items[activeIndex]) {
                e.preventDefault();
                add(activeIndex);
              } else if (e.key === "Backspace" && query === "") {
                removeLast();
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            },
          })}
        />
        {resolvedCount + guestEmails.length + fixedGuestEmails.length > 0 && (
          <span className="ml-auto shrink-0 pr-1 text-[11px] text-muted-foreground">
            {resolvedCount + guestEmails.length + fixedGuestEmails.length}{" "}
            {resolvedCount + guestEmails.length + fixedGuestEmails.length === 1 ? "person" : "people"}
          </span>
        )}
      </div>

      {open && (
        <FloatingPortal>
          <ul
            ref={refs.setFloating}
            id={listId}
            style={floatingStyles}
            className={panelClass}
            {...getFloatingProps()}
          >
            {items.length === 0 ? (
              <li className="px-2 py-2 text-xs text-muted-foreground">
                {directoryStatus === "ready" ? "No matches." : DIRECTORY_STATUS_LINE[directoryStatus]}
              </li>
            ) : (
              items.map((it, i) => {
                const isActive = i === activeIndex;
                const startsUsers = it.kind === "user" && i === firstUserIndex && firstUserIndex > 0;
                const startsEmail = it.kind === "email" && i > 0;
                return (
                  <li
                    key={
                      it.kind === "group" ? `g:${it.g.id}` : it.kind === "user" ? `u:${it.u.id}` : `e:${it.email}`
                    }
                    role="none"
                    className={startsUsers || startsEmail ? "mt-1 border-t border-border pt-1" : undefined}
                  >
                    <button
                      type="button"
                      role="option"
                      id={`${listId}-${i}`}
                      aria-selected={isActive}
                      tabIndex={-1}
                      ref={(node) => {
                        listRef.current[i] = node;
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                        isActive ? "bg-muted" : "hover:bg-muted",
                      )}
                      {...getItemProps({
                        // The input's blur would otherwise close the panel before
                        // the click could land on the row.
                        onMouseDown: (e) => e.preventDefault(),
                        onClick: () => add(i),
                      })}
                    >
                      {it.kind === "group" ? (
                        <>
                          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                            <UsersRound className="size-icon-sm shrink-0 text-muted-foreground" />
                            {it.g.name}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {it.g.memberIds.length} member{it.g.memberIds.length === 1 ? "" : "s"}
                          </span>
                        </>
                      ) : it.kind === "user" ? (
                        <PersonLabel name={userLabel(it.u)} photoUrl={it.u.photoUrl} secondary={it.u.daliEmail} />
                      ) : (
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                          <Mail className="size-icon-sm shrink-0 text-muted-foreground" />
                          Invite {it.email}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </FloatingPortal>
      )}
    </>
  );
}

// Candidate starts for the best times: every 15 minutes from 8am to 9pm, so an
// empty 3am never ranks as "everyone free".
const OPTIMAL_BAND_START_HOUR = 8;
const OPTIMAL_BAND_END_HOUR = 21;
const OPTIMAL_STEP_MINUTES = 15;
const OPTIMAL_MAX_RESULTS = 3;

export function ScheduleWeekGrid({
  participantIds,
  showingSelfOnly = false,
  users,
  workingHours,
  workingHoursEnabled,
  durationMinutes,
  timezone,
  weekStartIso,
  weekEndIso,
  onSelectRange,
  selectedStartLocal,
  selectedEndLocal,
  compact = false,
  hideAvailability = false,
  weekNav,
  enableOptimalTimes = false,
  availabilityUrl = "/api/calendar/group-availability",
  availabilityBody,
}: {
  participantIds: string[];
  // True when the caller is rendering the current user's own availability
  // (no participants picked yet) — used to relabel the header / legend.
  showingSelfOnly?: boolean;
  users: UserOption[];
  // The viewer's own working hours, used to stripe out non-working hours.
  workingHours: WhDay[];
  // False when the Working Hours feature is off — suppresses the stripes.
  workingHoursEnabled: boolean;
  durationMinutes: number;
  timezone: string;
  weekStartIso: string;
  weekEndIso: string;
  onSelectRange?: (startLocal: string, endLocal: string) => void;
  selectedStartLocal?: string;
  selectedEndLocal?: string;
  /**
   * Reduces per-hour row height substantially for use in space-constrained
   * contexts like the CreateEventModal left panel. Default false — the full
   * MeetingComposer grid is unchanged.
   */
  compact?: boolean;
  /**
   * When true, no availability tint is rendered and no fetch is issued — the
   * grid shows as a plain week skeleton. Used in CreateEventModal when there
   * are no guests (showing self-only availability is not useful). Default false
   * so MeetingComposer is unchanged.
   */
  hideAvailability?: boolean;
  /**
   * Controlled week arrows for the toolbar. Required when the caller owns the
   * week (CreateEventModal); omitted on /calendar, where the arrows navigate
   * `?weekStart=` and the loader supplies the new week.
   */
  weekNav?: { onShift: (weeks: number) => void; onToday: () => void };
  /**
   * Show the best times row above the grid. Off by default so the /calendar grid is
   * unchanged; the create/edit meeting modals turn it on.
   */
  enableOptimalTimes?: boolean;
  /** Where to POST for availability. Default is the member-directory endpoint;
   *  the partner portal points this at /api/partner/availability, which
   *  resolves participants server-side and never returns a perUser key. */
  availabilityUrl?: string;
  /** Extra fields merged into the POST body — the portal sends
   *  { applicationId } or { projectId } instead of real userIds. */
  availabilityBody?: Record<string, unknown>;
}) {
  const { panel } = useOsChrome();
  const [data, setData] = useState<GroupAvailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // When set (via the participant list under the grid), the grid overlays just
  // this one participant's free intervals so you can read one person's
  // availability at a glance instead of the aggregate gradient.
  const [hoveredUserId, setHoveredUserId] = useState<string | null>(null);
  const [pointedSlotMs, setPointedSlotMs] = useState<number | null>(null);
  // Length the "best times" ranking targets; seeds from the meeting's implied
  // duration.
  const [slotMinutes, setSlotMinutes] = useState<number>(() =>
    Number.isInteger(durationMinutes) &&
    durationMinutes >= MIN_LENGTH &&
    durationMinutes <= MAX_LENGTH
      ? durationMinutes
      : 30,
  );
  // Bumped to force the fetch effect to re-run without changing inputs (manual
  // refresh button + tab-focus refresh).
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  useRefreshOnFocus(refresh);

  // Stable key so the effect only re-fires on a real change. participantIds
  // itself is a fresh array each render — using it as a dep would make this
  // effect cancel+restart every render, leaving "Loading…" stuck on the screen.
  const participantKey = participantIds.slice().sort().join(",");
  // Same stabilization for availabilityBody — the portal passes a fresh
  // object literal ({ applicationId }) each render.
  const availabilityBodyKey = availabilityBody ? JSON.stringify(availabilityBody) : "";
  // The portal resolves its participants server-side, so it calls with
  // participantIds=[] and an availabilityBody instead — the grid must still
  // fetch (and render) in that case.
  const hasQuery = participantKey.length > 0 || availabilityBodyKey.length > 0;

  useEffect(() => {
    // When hideAvailability is set there's nothing to fetch — clear any stale
    // data immediately so no tints are painted.
    if (hideAvailability || !hasQuery) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    const ids = participantKey ? participantKey.split(",") : [];
    let cancelled = false;
    setLoading(true);
    setError(null);
    // durationMinutes is intentionally omitted: it only affects the server's
    // ≥-duration match windows (data.days), which this grid never reads — the
    // gradient and slot breakdown are built from per-user free intervals. Re-
    // fetching on every drag would just flash "Loading availability…".
    fetch(availabilityUrl, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userIds: ids,
        weekStartIso,
        weekEndIso,
        durationMinutes,
        timezone,
        ...(availabilityBodyKey ? (JSON.parse(availabilityBodyKey) as Record<string, unknown>) : {}),
      }),
    })
      .then(async (r) => {
        const json = await r.json();
        if (cancelled) return;
        if (!r.ok) {
          setError(json.error ?? "Failed to load availability");
          setData(null);
        } else {
          setData(json as GroupAvailResponse);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    participantKey,
    weekStartIso,
    weekEndIso,
    timezone,
    refreshKey,
    hideAvailability,
    hasQuery,
    availabilityUrl,
    availabilityBodyKey,
  ]);

  // Build the 7-day axis from the week window so empty days still render.
  const days = buildGridDays(weekStartIso, 7, timezone);

  // When2Meet-style availability gradient: each 15-min cell is tinted by the
  // fraction of participants free at that time. We render the gradient as the
  // background layer, leaving the Busy blocks out entirely — free vs. busy is
  // already encoded in the cell's saturation.
  const eventsByDay: Record<number, EventBlock[]> = {};
  const CELL_HOURS = SNAP_HOURS; // 15-minute availability cells
  const GRID_START_H = HOURS[0];
  const GRID_END_H = HOURS[HOURS.length - 1] + 1;
  const CELLS_PER_DAY = Math.round((GRID_END_H - GRID_START_H) / CELL_HOURS);

  // Compact mode renders the full-size grid (legible text) inside a scroll
  // container rather than scaling it down; focus the initial scroll around the
  // user's working-hours start (fallback ~7am) so day hours are in view without
  // dropping the ability to scroll to early-morning / late-night slots.
  const compactScrollRef = useRef<HTMLDivElement | null>(null);
  const focusHour = (() => {
    const starts = (workingHours ?? [])
      .flatMap((d) => (d.segments ?? []).map((s) => s.startMinute / 60))
      .filter((h) => Number.isFinite(h));
    const earliest = starts.length ? Math.min(...starts) : 8;
    return Math.max(GRID_START_H, earliest - 1);
  })();
  useEffect(() => {
    if (compact && compactScrollRef.current) {
      compactScrollRef.current.scrollTop = Math.max(0, (focusHour - GRID_START_H) * HOUR_PX);
    }
  }, [compact, weekStartIso, focusHour, GRID_START_H]);

  // A participant is "known" only if we have a real busy source for them (a
  // linked calendar that synced). Without one, their computed `free` is just
  // working-hours-minus-nothing (or a 24/7 default) — NOT confirmed-free.
  // Counting that as free is exactly what made a slot read "11/11 free" when
  // some of those people were actually busy, so we keep unknown participants out
  // of every free count and surface them as their own group instead.
  // The partner-portal aggregate endpoint never returns a perUser key — there
  // is nothing per-person to compute, so every per-user feature below (the
  // gradient, the Available/Busy split, hover, "best times") is skipped in
  // favor of the aggregate `days` buckets built further down.
  const isAggregate = !!data && !data.perUser;
  const isKnown = (userId: string): boolean => {
    const u = data?.perUser?.find((p) => p.userId === userId);
    return !!u && u.hasCalendar && !u.calendarError;
  };
  const unknownParticipantIds = participantIds.filter((id) => !isKnown(id));
  const knownCount = participantIds.length - unknownParticipantIds.length;

  // Pre-parse each KNOWN participant's free intervals into sorted (startMs,
  // endMs) tuples for fast containment checks below. Unknown participants are
  // excluded so they never tint a cell as "free".
  const perUserFree: { startMs: number; endMs: number }[][] = data?.perUser
    ? data.perUser
        .filter((u) => isKnown(u.userId))
        .map((u) =>
          u.free
            .map((iv) => ({
              startMs: new Date(iv.startIso).getTime(),
              endMs: new Date(iv.endIso).getTime(),
            }))
            .sort((a, b) => a.startMs - b.startMs),
        )
    : [];

  const dayBounds = days.map(({ dateUtc: d }) => {
    const midnight = (offset: number) =>
      zonedDayStartUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate() + offset, timezone).getTime();
    return { startMs: midnight(0), endMs: midnight(1) };
  });

  function cellMs(colIdx: number, hour: number): number {
    const minutes = Math.round(hour * 60);
    const { startMs, endMs } = dayBounds[colIdx]!;
    // Zone lookups are slow and this runs per cell, so only clock-change days pay for one.
    if (endMs - startMs === 86_400_000) return startMs + minutes * 60_000;
    const d = days[colIdx]!.dateUtc;
    return zonedWallTimeUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, minutes, timezone).getTime();
  }

  function wallHour(ms: number): number {
    return getZonedHourFraction(new Date(ms), timezone);
  }

  const selectedRange = (() => {
    const startIso = zonedLocalToIso(selectedStartLocal ?? "", timezone);
    const endIso = zonedLocalToIso(selectedEndLocal ?? "", timezone);
    if (!startIso || !endIso || endIso <= startIso) return null;
    const startHour = wallHour(Date.parse(startIso));
    const sameDay = selectedStartLocal!.slice(0, 10) === selectedEndLocal!.slice(0, 10);
    const duration = (sameDay ? wallHour(Date.parse(endIso)) : 24) - startHour;
    if (duration <= 0) return null;
    return {
      dow: new Date(`${selectedStartLocal!.slice(0, 10)}T00:00:00Z`).getUTCDay(),
      startHour,
      duration,
      startMs: Date.parse(startIso),
      endMs: Date.parse(endIso),
    };
  })();

  function freeCountAtCell(cellStartMs: number, cellEndMs: number): number {
    let n = 0;
    for (const intervals of perUserFree) {
      let covered = false;
      for (const iv of intervals) {
        if (iv.endMs <= cellStartMs) continue;
        if (iv.startMs > cellStartMs) break;
        if (iv.startMs <= cellStartMs && iv.endMs >= cellEndMs) {
          covered = true;
        }
        break;
      }
      if (covered) n += 1;
    }
    return n;
  }

  // Build per-day cell tints. Each entry is { startHour, durationHours, alpha }
  // ready to render as a colored absolute-positioned block.
  type CellTint = { startHour: number; alpha: number; all: boolean };
  const tintsByColIdx: CellTint[][] = data
    ? days.map((d, colIdx) => {
        const cells: CellTint[] = [];
        for (let i = 0; i < CELLS_PER_DAY; i++) {
          const hour = GRID_START_H + i * CELL_HOURS;
          const cellStartMs = cellMs(colIdx, hour);
          const cellEndMs = cellMs(colIdx, hour + CELL_HOURS);
          const k = freeCountAtCell(cellStartMs, cellEndMs);
          if (k === 0) continue;
          // Denominator is the number of participants we actually have data for,
          // so unknown members don't dilute (or inflate) the shade.
          const alpha = knownCount > 0 ? k / knownCount : 0;
          cells.push({ startHour: hour, alpha, all: knownCount > 0 && k === knownCount });
        }
        // Reference d so the linter doesn't complain (we may use it later).
        void d;
        return cells;
      })
    : [];

  // Per-day free blocks for the single hovered participant. When set, the grid
  // paints these (solid green) instead of the aggregate gradient so the user
  // can read one person's availability at a glance. Each interval is clamped to
  // the visible [GRID_START_H, GRID_END_H) window of its day column.
  const hoveredFreeByColIdx: { startHour: number; durationHours: number }[][] =
    data?.perUser && hoveredUserId
      ? (() => {
          const free = data.perUser!.find((u) => u.userId === hoveredUserId)?.free ?? [];
          const ivs = free
            .map((iv) => ({
              startMs: new Date(iv.startIso).getTime(),
              endMs: new Date(iv.endIso).getTime(),
            }))
            .sort((a, b) => a.startMs - b.startMs);
          return days.map((_, colIdx) => {
            const winStartMs = cellMs(colIdx, GRID_START_H);
            const winEndMs = cellMs(colIdx, GRID_END_H);
            const blocks: { startHour: number; durationHours: number }[] = [];
            for (const iv of ivs) {
              const s = Math.max(iv.startMs, winStartMs);
              const e = Math.min(iv.endMs, winEndMs);
              if (e <= s) continue;
              blocks.push({
                startHour: wallHour(s),
                durationHours: (e - s) / 3_600_000,
              });
            }
            return blocks;
          });
        })()
      : [];

  const usersById = new Map(users.map((u) => [u.id, u]));
  const perUserById = new Map((data?.perUser ?? []).map((p) => [p.userId, p]));

  const personOf = (id: string): Person => {
    const user = usersById.get(id);
    return { id, name: user ? userLabel(user) : id };
  };

  /** Everyone invited, by what they are doing for a whole slot. Someone with no
   *  busy source is unknown, never free or busy. */
  function peopleAt(startMs: number, endMs: number): PeopleAt {
    const people: PeopleAt = { available: [], busy: [], outsideHours: [], unknown: [] };
    for (const uid of participantIds) {
      const status = isKnown(uid)
        ? slotStatus(perUserById.get(uid) ?? { free: [], working: [] }, startMs, endMs)
        : "unknown";
      people[status].push(personOf(uid));
    }
    return people;
  }

  function namesAt(startMs: number, endMs: number): AvailabilityNames {
    const { available, busy, outsideHours, unknown } = peopleAt(startMs, endMs);
    const names = (people: Person[]) => people.map((p) => p.name);
    return { available: names(available), busy: names(busy), outsideHours: names(outsideHours), unknown: names(unknown) };
  }

  const canProbe = !!data?.perUser && !hideAvailability && participantIds.length > 0;
  const selectedSlot =
    selectedRange && data?.perUser && participantIds.length > 0
      ? { ...selectedRange, ...peopleAt(selectedRange.startMs, selectedRange.endMs) }
      : null;

  // ── Aggregate mode (no perUser — the partner portal's endpoint) ──────────
  // Paint each day's free windows straight from the server's `days` buckets
  // instead of the per-15-min gradient above, and reduce the selected-slot
  // overlay to a plain free/not-free badge — there's no per-person breakdown
  // to show.
  const aggregateFreeByColIdx: { startHour: number; durationHours: number }[][] =
    isAggregate && data
      ? days.map((d) => data.days.find((b) => b.dayOfWeek === d.dayOfWeek)?.matches ?? [])
      : [];

  type AggregateSelected = {
    dow: number;
    startHour: number;
    duration: number;
    free: boolean;
    outsideHours: boolean;
  };
  let aggregateSelected: AggregateSelected | null = null;
  if (isAggregate && data && selectedRange) {
    const { dow, startHour, duration } = selectedRange;
    const bucket = data.days.find((b) => b.dayOfWeek === dow);
    const within = (rows: { startHour: number; durationHours: number }[] | undefined) =>
      !!rows?.some(
        (m) => m.startHour <= startHour && m.startHour + m.durationHours >= startHour + duration,
      );
    const free = within(bucket?.matches);
    const outsideHours = !free && !within(bucket?.working);
    aggregateSelected = { dow, startHour, duration, free, outsideHours };
  }

  // Best times, ranked from the availability the grid already loaded (see
  // ~/calendar/lib/optimal-times). Recomputed every render so it always matches
  // the current participants / week / length; nothing is auto-applied.
  // perUserFree is already known-only and sorted, and the day anchors come from
  // the same cellMs the gradient uses, so each freeCount matches the count the
  // slot shows once picked.
  const suggestions: RankedSlot[] =
    enableOptimalTimes && !hideAvailability && !showingSelfOnly && knownCount > 0
      ? findOptimalSlots({
          dayMinuteMs: days.map((_, i) => (minute: number) => cellMs(i, minute / 60)),
          perUserFree,
          bandStartHour: OPTIMAL_BAND_START_HOUR,
          bandEndHour: OPTIMAL_BAND_END_HOUR,
          stepMinutes: OPTIMAL_STEP_MINUTES,
          durationMinutes: slotMinutes,
          maxResults: OPTIMAL_MAX_RESULTS,
          // Never suggest a slot that's already passed on the current week.
          minStartMs: Date.now(),
        })
      : [];
  const weekGrid = (
    <WeekGrid
      days={days}
      eventsByDay={eventsByDay}
      showSubHourGrid
      // The availability grid always lives inside a scrollport (the compact
      // preview's own box, or the /calendar composer's scroll section), so pin
      // the weekday header — otherwise it scrolls off and you lose which day
      // each column is.
      stickyHeader
      timezone={timezone}
      backgroundLayer={(dayIdx) => (
        <>
          {!hideAvailability && (
            isAggregate ? (
              // Aggregate mode: paint the server's free windows directly
              // (solid green) — there's no per-user gradient to compute.
              (aggregateFreeByColIdx[dayIdx] ?? []).map((b, i) => (
                <BlockBlock
                  key={`agg-${i}`}
                  topHour={GRID_START_H}
                  startHour={b.startHour}
                  duration={b.durationHours}
                  style={{ backgroundColor: availabilityTint(1) }}
                />
              ))
            ) : hoveredUserId ? (
              // One participant's own free intervals (solid green), so the
              // user can read that person's availability at a glance.
              (hoveredFreeByColIdx[dayIdx] ?? []).map((b, i) => (
                <BlockBlock
                  key={`hover-${i}`}
                  topHour={GRID_START_H}
                  startHour={b.startHour}
                  duration={b.durationHours}
                  style={{ backgroundColor: availabilityTint(1) }}
                />
              ))
            ) : (
              /* Aggregate gradient. Drawn first so the stripes layer on top. */
              (tintsByColIdx[dayIdx] ?? []).map((t, i) => (
                <BlockBlock
                  key={`tint-${i}`}
                  topHour={GRID_START_H}
                  startHour={t.startHour}
                  duration={CELL_HOURS}
                  // Reserve the deep end of the ramp for "everyone's free" and
                  // compress partial coverage into the lighter end, so a fully-
                  // free stretch reads as a distinctly bolder band instead of
                  // just a slightly deeper shade of "almost everyone".
                  style={{ backgroundColor: availabilityTint(t.all ? 1 : t.alpha * 0.7) }}
                />
              ))
            )
          )}
          {workingHoursStripeLayer(workingHours, days[dayIdx].dayOfWeek, {
            enabled: workingHoursEnabled,
          })}
        </>
      )}
      overlayLayer={(dayIdx) => {
        const dayStartMs = cellMs(dayIdx, 0);
        const dayEndMs = cellMs(dayIdx, 24);
        return (
          <>
            {suggestions.map((s) =>
              s.startMs >= dayStartMs && s.startMs < dayEndMs ? (
                <div
                  key={s.startMs}
                  data-best-time={formatTimeOnly(new Date(s.startMs), timezone)}
                  data-pointed={s.startMs === pointedSlotMs || undefined}
                  className={cn(
                    "pointer-events-none absolute left-0.5 right-0.5 z-[2] overflow-hidden rounded-md border border-os-accent-ink px-1.5 text-xs font-semibold text-os-accent-ink",
                    s.startMs === pointedSlotMs ? "bg-os-accent-ink/20" : "bg-card",
                  )}
                  style={{
                    top: (wallHour(s.startMs) - GRID_START_H) * HOUR_PX,
                    height: ((s.endMs - s.startMs) / 3_600_000) * HOUR_PX,
                  }}
                >
                  {formatTimeOnly(new Date(s.startMs), timezone)}
                </div>
              ) : null,
            )}
            {selectedSlot && days[dayIdx]?.dayOfWeek === selectedSlot.dow && (
              <SelectedSlotBlock
                startHour={selectedSlot.startHour}
                duration={selectedSlot.duration}
                label={formatTimeOnly(new Date(selectedSlot.startMs), timezone)}
              />
            )}
            {aggregateSelected && days[dayIdx]?.dayOfWeek === aggregateSelected.dow && (
              <div
                className={cn(
                  "absolute left-0 right-0 z-[3] rounded-md border-2",
                  aggregateSelected.free
                    ? "border-os-green bg-os-green/15"
                    : "border-os-accent-ink bg-os-accent-ink/10",
                )}
                style={{
                  top: (aggregateSelected.startHour - HOURS[0]) * HOUR_PX,
                  height: aggregateSelected.duration * HOUR_PX,
                }}
              >
                <div
                  className={cn(
                    "m-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold shadow-sm",
                    aggregateSelected.free
                      ? "bg-os-green text-background"
                      : "bg-os-accent text-os-on-accent",
                  )}
                >
                  {aggregateSelected.free
                    ? "Everyone's free"
                    : aggregateSelected.outsideHours
                      ? "Outside working hours"
                      : "Not everyone's free"}
                </div>
              </div>
            )}
            {canProbe && (
              <AvailabilityProbe
                dayOfWeek={days[dayIdx]!.dayOfWeek}
                timezone={timezone}
                at={(hour) => cellMs(dayIdx, hour)}
                namesFor={namesAt}
                onPick={
                  onSelectRange &&
                  ((hour) => {
                    const { dateUtc } = days[dayIdx]!;
                    const end = Math.min(24, hour + (durationMinutes > 0 ? durationMinutes : 30) / 60);
                    onSelectRange(dayHourToLocal(dateUtc, hour), dayHourToLocal(dateUtc, end));
                  })
                }
              />
            )}
          </>
        );
      }}
      onDayPointerSelect={
        onSelectRange
          ? (dayIdx, startHour, endHour) => {
              const day = days[dayIdx];
              if (!day) return;
              onSelectRange(
                dayHourToLocal(day.dateUtc, startHour),
                dayHourToLocal(day.dateUtc, endHour),
              );
            }
          : undefined
      }
    />
  );

  return (
    <section className={cn(panel, "p-4 flex flex-col", compact && "min-h-0")}>
      <WeekToolbar
        monthLabel={formatDateRange(days[0]!.dateUtc, days[6]!.dateUtc, "UTC")}
        weekStartIso={weekStartIso}
        weekNav={weekNav}
        onRefresh={refresh}
        refreshing={loading}
        legend={
          hideAvailability
            ? undefined
            : showingSelfOnly
              ? [{ swatch: availabilityTint(1), label: "Free" }]
              : [
                  { swatch: availabilityTint(0.33), label: "Few free" },
                  { swatch: availabilityTint(0.66), label: "Some free" },
                  { swatch: availabilityTint(1), label: "All free" },
                ]
        }
      />
      {!hasQuery ? null : (
        <>
          {!hideAvailability && loading && (
            <SkeletonRows rows={2} lines={1} label="Loading availability" className="px-4" />
          )}
          {!hideAvailability && error && (
            <div className="px-4 py-2 text-xs text-destructive">{error}</div>
          )}
          {enableOptimalTimes && !hideAvailability && !showingSelfOnly && (
            <BestTimes
              slots={suggestions}
              knownCount={knownCount}
              unknownCount={unknownParticipantIds.length}
              ready={!!data}
              minutes={slotMinutes}
              onMinutesChange={setSlotMinutes}
              timezone={timezone}
              pickedStartMs={selectedRange?.startMs}
              onPick={
                onSelectRange &&
                ((slot) => {
                  const toLocal = (ms: number) => isoToZonedLocal(new Date(ms).toISOString(), timezone);
                  onSelectRange(toLocal(slot.startMs), toLocal(slot.endMs));
                  if (compactScrollRef.current) {
                    compactScrollRef.current.scrollTop = (wallHour(slot.startMs) - 1 - GRID_START_H) * HOUR_PX;
                  }
                })
              }
              onPoint={setPointedSlotMs}
              namesFor={namesAt}
              onNextWeek={weekNav && (() => weekNav.onShift(1))}
            />
          )}
          {compact ? (
            // Full-size grid in a scroll container (legible text), pre-scrolled
            // to the user's day hours; scroll for early-morning / late slots.
            <div
              ref={compactScrollRef}
              className="w-full min-h-0 flex-1 overflow-y-auto"
              style={{ maxHeight: "26rem" }}
            >
              {weekGrid}
            </div>
          ) : (
            weekGrid
          )}
          {!hideAvailability && !showingSelfOnly && data && participantIds.length > 0 && (
            <WhoIsFree
              people={
                selectedSlot ?? {
                  available: participantIds.filter(isKnown).map(personOf),
                  busy: [],
                  outsideHours: [],
                  unknown: unknownParticipantIds.map(personOf),
                }
              }
              picked={!!selectedSlot}
              pointedId={hoveredUserId}
              onPoint={setHoveredUserId}
            />
          )}
        </>
      )}
    </section>
  );
}

function SelectedSlotBlock({ startHour, duration, label }: { startHour: number; duration: number; label: string }) {
  return (
    <div
      className="absolute left-0.5 right-0.5 z-[3] overflow-hidden rounded-md bg-os-accent px-1.5 text-xs font-semibold text-os-on-accent"
      style={{ top: (startHour - HOURS[0]) * HOUR_PX, height: duration * HOUR_PX }}
    >
      {label}
    </div>
  );
}
