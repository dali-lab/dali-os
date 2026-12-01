import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useRevalidator } from "react-router";
import { CalendarDays, Check, ChevronDown, ChevronRight, Link2, UsersRound, X } from "lucide-react";
import { cn } from "~/lib/cn";
import { SearchInput } from "~/components/ui/SearchInput";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { IconButton } from "~/components/ui/IconButton";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { LinkArtIcon } from "~/booking/components/LinkArt";
import { copyText } from "~/booking/lib/clipboard";
import { MiniMonth } from "~/calendar/components/MiniMonth";
import { roleColor } from "~/calendar/lib/event-block";
import { CustomHiresManager, archiveCustomHire } from "~/calendar/components/CustomHiresManager";
import { userLabel } from "~/calendar/components/scheduling";
import { GeneralCalendarPrompt } from "~/calendar/components/settings-cards";
import { SegmentedTabButtons } from "~/components/ui/SegmentedTabs";
import type {
  CalendarLinkDTO,
  CalendarView,
  GroupOption,
  LoaderData,
  UserOption,
  TimesheetHoursScope,
} from "~/calendar/lib/types";
import type { LayerVisibility } from "~/calendar/lib/layers";
import type { RoleInstance } from "~/lib/roles";

// The Events page's left rail, Google-Calendar shaped: the month navigator on
// top, then one foldable group per linked account listing its calendars.
//
// These checkboxes only control what the grid *draws* (the `hiddenCals` set,
// persisted to localStorage). Which calendars count toward availability, and
// which one is the main write target, stay on the Availability tab — this rail
// is for looking, not configuring.

/** One checkbox row: colour swatch + name. Shared by real sub-calendars and the
 *  built-in overlays below them, so a toggle reads the same wherever it came
 *  from. */
function CalendarRow({
  label,
  color,
  checked,
  onToggle,
}: {
  label: string;
  color: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted/50"
    >
      <span
        className={cn(
          "flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[4px] border-2 transition-colors",
          checked ? "text-white" : "bg-transparent",
        )}
        style={{ borderColor: color, backgroundColor: checked ? color : undefined }}
      >
        {checked && <Check className="h-3 w-3 stroke-[3]" />}
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-sm", checked ? "text-foreground" : "text-muted-foreground")}>
        {label}
      </span>
    </button>
  );
}

function AccountGroup({
  link,
  hiddenCals,
  toggleHiddenCal,
}: {
  link: CalendarLinkDTO;
  hiddenCals: Set<string>;
  toggleHiddenCal: (id: string) => void;
}) {
  // Folded by default: with several linked accounts the rail is otherwise a
  // wall of sub-calendars, and the checkboxes are a rarely-touched control.
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  const subs = link.subCalendars ?? [];

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md px-1 py-1.5 text-left text-sm font-semibold text-foreground hover:bg-muted/50"
      >
        <Chevron className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{link.displayName || link.externalEmail}</span>
      </button>

      {open && (
        <ul className="flex flex-col gap-0.5 pl-2">
          {subs.length === 0 && (
            <li className="px-2 py-1 text-xs italic text-muted-foreground">No calendars.</li>
          )}
          {subs.map((sub) => (
            <li key={sub.id}>
              <CalendarRow
                label={sub.primary ? "Primary" : sub.summary}
                color={sub.color ?? "#9ca3af"}
                checked={!hiddenCals.has(sub.id)}
                onToggle={() => toggleHiddenCal(sub.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Google's "Meet with…" box. Picking someone — or a whole group — opens the
 *  create modal with them invited rather than filtering the grid, so the next
 *  step is scheduling. */
export function MeetWith({
  users,
  groups,
  onPick,
  onPickGroup,
}: {
  users: UserOption[];
  groups: GroupOption[];
  onPick: (userId: string) => void;
  onPickGroup: (groupId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const groupMatches = q
    ? groups.filter((g) => g.name.toLowerCase().includes(q)).slice(0, 4)
    : [];
  const matches = q
    ? users
        .filter(
          (u) =>
            `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
            (u.daliEmail ?? "").toLowerCase().includes(q),
        )
        .slice(0, 8)
    : [];

  return (
    <div className="flex flex-col gap-1">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        Meet with
      </h2>
      <div className="relative">
        <SearchInput
          size="sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people or groups"
        />
        {(groupMatches.length > 0 || matches.length > 0) && (
          <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-56 overflow-y-auto rounded-lg cal-surface p-1">
            {groupMatches.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  onPickGroup(g.id);
                  setQuery("");
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <UsersRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{g.name}</span>
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {g.memberIds.length} member{g.memberIds.length === 1 ? "" : "s"}
                </span>
              </button>
            ))}
            {matches.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  onPick(u.id);
                  setQuery("");
                }}
                className="w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60"
              >
                {userLabel(u)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type SidebarBookingLink = NonNullable<LoaderData["bookingLinks"]>[number];

function BookingLinkRow({ link }: { link: SidebarBookingLink }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function copy() {
    if (!(await copyText(link.url))) return toast.error("Couldn't copy the link. Open Manage to copy it from there.");
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <li className="flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-muted/50">
      <LinkArtIcon linkId={link.id} artSalt={link.artSalt} size={20} muted={link.paused} />
      <span className={cn("min-w-0 flex-1 truncate text-sm", link.paused ? "text-muted-foreground" : "text-foreground")}>
        {link.title}
      </span>
      {link.paused ? (
        <span className="shrink-0 text-xs text-muted-foreground">Paused</span>
      ) : copied ? (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-os-green" role="status">
          <Check className="h-3.5 w-3.5" aria-hidden /> Copied
        </span>
      ) : (
        <IconButton label={`Copy link for ${link.title}`} icon={Link2} onClick={copy} className="shrink-0" />
      )}
    </li>
  );
}

/** The sidebar's booking links: one row per link with a copy button, and a link to the manage page. */
export function BookingLinksSection({ links }: { links: LoaderData["bookingLinks"] }) {
  const flagOn = useFeatureFlag("booking-links");
  if (!flagOn || !links) return null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Booking links</h2>
        <Link to="/calendar/booking-links" className="text-xs font-semibold text-os-accent hover:underline">
          Manage
        </Link>
      </div>
      {links.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">No booking links yet.</p>
      ) : (
        <ul className="flex flex-col">
          {links.map((link) => (
            <BookingLinkRow key={link.id} link={link} />
          ))}
        </ul>
      )}
    </div>
  );
}

const VIEW_LABELS: Record<CalendarView, string> = { month: "Month", week: "Week", day: "Day", agenda: "Agenda" };

/** The colours a role can be assigned. A fixed set keeps the grid legible —
 *  free-form hex would let someone pick something unreadable on either theme. */
const ROLE_SWATCHES = [
  "#7fb3e0", "#a68cf0", "#7fcfc3", "#f2b84b",
  "#fd9999", "#9fe0a8", "#e08ac0", "#8a8a94",
];

/** One role: a swatch that opens the palette, the role's name, its hours over
 *  the chosen scope, and — for a self-added job only — a remove button. */
function RoleRow({
  label,
  color,
  hours,
  onPick,
  onDelete,
  onHover,
}: {
  label: string;
  color: string;
  hours: number;
  onPick: (hex: string) => void;
  onDelete?: () => void;
  onHover: (hovering: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="group relative flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/50"
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onHover(false);
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Change colour for ${label}`}
        className="h-[15px] w-[15px] shrink-0 rounded-[4px] ring-1 ring-inset ring-black/15"
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{label}</span>
      {/* Fixed width + right alignment so the totals read as a column, and a
          reserved slot for the remove button so a deletable row doesn't shove
          its hours left of the rows above it. */}
      <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {hours.toFixed(1)}h
      </span>
      <span className="flex w-4 shrink-0 justify-end">
        {onDelete && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDelete();
            }}
            aria-label={`Remove ${label}`}
            title="Remove this job"
            className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 touch:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </span>
      {open && (
        <div className="absolute left-0 top-[calc(100%+2px)] z-40 grid grid-cols-4 gap-1.5 rounded-lg cal-surface p-2">
          {ROLE_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={hex}
              onClick={() => {
                onPick(hex);
                setOpen(false);
              }}
              className="h-5 w-5 rounded-[4px] ring-1 ring-inset ring-black/15"
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Month / Week / Day / Agenda. It rides above the mini-month because both
 *  control what the grid shows for a date — the header keeps the date itself
 *  and the Calendar/Timesheet mode. Four labels don't fit the rail at the
 *  header's type size, so this is the one size down. */
function ViewSwitcher({
  view,
  onChangeView,
}: {
  view: CalendarView;
  onChangeView: (v: CalendarView) => void;
}) {
  return (
    <div className="mx-2 flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="Calendar view">
      {(["month", "week", "day", "agenda"] as CalendarView[]).map((v) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={v === view}
          onClick={() => onChangeView(v)}
          className={cn(
            "flex-1 rounded-md px-1.5 py-1 text-xs font-semibold transition-colors",
            v === view ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {VIEW_LABELS[v]}
        </button>
      ))}
    </div>
  );
}

type CalendarSidebarProps = {
  data: LoaderData;
  focusDate: Date;
  onPickDate: (dateUtc: Date) => void;
  hiddenCals: Set<string>;
  toggleHiddenCal: (id: string) => void;
  layers: LayerVisibility;
  view: CalendarView;
  onChangeView: (v: CalendarView) => void;
  myRoles: RoleInstance[];
  roleColors: Record<string, string>;
  /** Hours logged against each role over `hoursScope`, keyed like the colours. */
  roleHours: Record<string, number>;
  hoursScope: TimesheetHoursScope;
  onChangeHoursScope: (scope: TimesheetHoursScope) => void;
  /** "Sep 27 – Oct 3" — the days `roleHours` covers, so the totals say which. */
  hoursRangeLabel: string;
  setRoleColor: (roleKey: string, hex: string) => void;
  /** The role the pointer is over in the rail, or null, so the grid can pick out its hours. */
  onHoverRole: (roleKey: string | null) => void;
  /** The lab directory for Meet with; fetched after load, so empty at first. */
  users: UserOption[];
  groups: GroupOption[];
  /** Open the create modal with this person (or this whole group) already
   *  invited, on the current week, so their availability is on screen
   *  immediately. */
  onMeetWith: (userId: string) => void;
  onMeetWithGroup: (groupId: string) => void;
};

/** Inner content shared by the desktop rail and the mobile drawer. */
function CalendarSidebarContent({
  data,
  focusDate,
  onPickDate,
  hiddenCals,
  toggleHiddenCal,
  layers,
  view,
  onChangeView,
  myRoles,
  roleColors,
  roleHours,
  hoursScope,
  onChangeHoursScope,
  hoursRangeLabel,
  setRoleColor,
  onHoverRole,
  users,
  groups,
  onMeetWith,
  onMeetWithGroup,
}: CalendarSidebarProps) {
  const revalidator = useRevalidator();
  const dialog = useDialog();
  const toast = useToast();
  const links = data.calendarLinks.filter((l) => l.enabled);
  const [archivedIds, setArchivedIds] = useState<ReadonlySet<string>>(new Set());
  const visibleRoles = myRoles.filter((r) => !archivedIds.has(r.roleRefId));

  async function archiveRole(id: string, label: string) {
    const ok = await dialog.confirm({
      title: `Remove ${label}?`,
      description:
        "It stops showing up as a job you can log hours against. Hours you already logged against it stay on your timesheet.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    setArchivedIds((prev) => new Set(prev).add(id));
    const result = await archiveCustomHire(id);
    if (result.error) {
      setArchivedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast.error(result.error);
      return;
    }
    revalidator.revalidate();
  }

  return (
    <>
      {/* One group, not two: the rail's gap-5 plus MiniMonth's own p-2 left the
          switcher floating well clear of the month it belongs to. */}
      <div className="flex flex-col gap-1">
        <ViewSwitcher view={view} onChangeView={onChangeView} />
        <MiniMonth focusDate={focusDate} view={view} timezone={data.timezone} onPick={onPickDate} />
      </div>

      {/* Scheduling someone is a calendar act — in timesheet mode the rail is
          about hours already worked, so the search box only gets in the way.
          A viewer with nobody to search (the portal calendar withholds the lab
          directory) gets no box at all rather than one that can never answer. */}
      {!layers.logged && data.hasDirectory && (
        <MeetWith users={users} groups={groups} onPick={onMeetWith} onPickGroup={onMeetWithGroup} />
      )}

      {!layers.logged && <BookingLinksSection links={data.bookingLinks} />}

      {/* Which calendars to draw is a question about events. In timesheet
          mode the grid draws logged hours, so the whole group goes with
          Meet with rather than sitting there inert. */}
      {!layers.logged && (
        <div className="flex flex-col gap-1">
          <h2 className="px-1 pb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            My calendars
          </h2>
          {links.length === 0 ? (
            <p className="px-1 text-xs text-muted-foreground">
              No calendars linked yet.
            </p>
          ) : (
            links.map((link) => (
              <AccountGroup
                key={link.id}
                link={link}
                hiddenCals={hiddenCals}
                toggleHiddenCal={toggleHiddenCal}
              />
            ))
          )}
          {/* Nudge to add the shared DALI General Calendar, below the member's own
              calendars because it's the odd one out — a calendar they don't have
              yet. `data.calendarLinks` unfiltered, not the `enabled` subset above:
              the loader derived "missing" from every link, so filtering here would
              hide the prompt from someone whose only Google account is disabled
              while the state still says they need it. */}
          {data.generalCalendar === "missing" && (
            <div className="px-1 pt-1">
              <GeneralCalendarPrompt links={data.calendarLinks} />
            </div>
          )}
        </div>
      )}

      {/* Timesheet is a way of *looking* at the grid, not a calendar to overlay,
          so the mode itself lives in the header beside the date. What's left
          here is what the mode needs: the roles being logged against. */}
      {layers.logged && (
        <div className="flex flex-col gap-2">
          {/* Payroll approves by period; a member paces by week. The totals
              below answer whichever one is selected, and the range underneath
              spells out the days so neither reading is a guess. */}
          <div className="mb-1 flex flex-col gap-2.5">
            <SegmentedTabButtons
              size="sm"
              stretch
              label="Hours totalled over"
              items={[
                { label: "Week", active: hoursScope === "week", onClick: () => onChangeHoursScope("week") },
                {
                  label: "Pay period",
                  active: hoursScope === "period",
                  onClick: () => onChangeHoursScope("period"),
                },
              ]}
            />
            <p className="text-center text-xs text-muted-foreground">{hoursRangeLabel}</p>
          </div>
          <h2 className="px-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Roles
          </h2>
          <ul className="flex flex-col gap-0.5">
            {visibleRoles.map((r) => {
              const key = `${r.assignmentType}:${r.roleRefId}`;
              return (
                <li key={key}>
                  <RoleRow
                    label={r.label}
                    color={roleColors[key] ?? roleColor(key).dot}
                    hours={roleHours[key] ?? 0}
                    onPick={(hex) => setRoleColor(key, hex)}
                    onHover={(hovering) => onHoverRole(hovering ? key : null)}
                    // Only a job you added yourself can be removed — a DALI
                    // assignment comes from staffing, not from this list.
                    onDelete={
                      r.assignmentType === "Custom"
                        ? () => archiveRole(r.roleRefId, r.label)
                        : undefined
                    }
                  />
                </li>
              );
            })}
          </ul>
          {/* Sums the rows above it, not every entry in range: a total that
              didn't match the column it closes would read as a bug. Same
              trailing widths as RoleRow so the two numbers share an edge. */}
          {visibleRoles.length > 0 && (
            <div className="flex items-center gap-2.5 border-t border-border px-2 pt-2">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">Total</span>
              <span className="w-12 shrink-0 text-right text-xs font-semibold tabular-nums text-foreground">
                {`${visibleRoles
                  .reduce((sum, r) => sum + (roleHours[`${r.assignmentType}:${r.roleRefId}`] ?? 0), 0)
                  .toFixed(1)}h`}
              </span>
              <span className="w-4 shrink-0" />
            </div>
          )}
          <CustomHiresManager
            hires={visibleRoles
              .filter((r) => r.assignmentType === "Custom")
              .map((r) => ({ id: r.roleRefId, label: r.label }))}
            onArchive={(h) => archiveRole(h.id, h.label)}
          />
        </div>
      )}
    </>
  );
}

export function CalendarSidebar(props: CalendarSidebarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <>
      {/* Mobile toggle button — only visible below lg. Sits outside the aside so
          it participates in the flex row that holds it + the grid section. */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label="Open calendars panel"
        className="lg:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <CalendarDays className="h-4 w-4" />
      </button>

      {/* Desktop rail — hidden below lg, same as before. */}
      {/* pr-4 on top of the row's gap: the rail scrolls, so its own right edge is
          where a scrollbar lands, and the mini-month's cells ran up against the
          grid without it. -ml-1 pl-1 (and the extra 0.25rem of width) give the
          left edge the same room: the rail clips at its padding box, so a
          focused field's ring lost its left side. */}
      <aside className="hidden w-[16.25rem] min-h-0 min-w-0 shrink-0 flex-col gap-5 overflow-x-hidden overflow-y-auto -ml-1 pl-1 pr-4 lg:flex">
        <CalendarSidebarContent {...props} />
      </aside>

      {/* Mobile slide-over drawer — rendered in a portal so it's not clipped by
          the grid's overflow-x-auto ancestor. */}
      {drawerOpen && typeof document !== "undefined" && createPortal(
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/40"
            aria-hidden
            onClick={() => setDrawerOpen(false)}
          />
          {/* Drawer panel */}
          <div
            role="dialog"
            aria-label="Calendars"
            className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col gap-5 overflow-y-auto bg-card px-4 py-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">Calendars</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close calendars panel"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <CalendarSidebarContent {...props} />
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
