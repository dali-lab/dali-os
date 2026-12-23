// Shared calendar DTOs and view types.
//
// These live in a client-safe module (no server-only imports) so the calendar
// components extracted out of the monolithic route — and the new unified
// calendar screen — can share one set of types without importing the route
// module (which pulls in prisma / google-calendar and would leak server code
// into the client bundle).

import type { RoleInstance } from "~/lib/roles";
import type { GeneralCalendarState } from "~/calendar/lib/general-calendar";
import type { OfferingInstructor, OfferingLevel, OfferingSession } from "~/calendar/lib/offering";

/** The unified calendar's three views. */
export type CalendarView = "day" | "week" | "month" | "agenda";

/** What the Timesheet rail's per-role hours are totalled over: the visible
 *  Sun–Sat week, or the whole pay period that week sits in. */
export type TimesheetHoursScope = "week" | "period";

export type WhSegment = {
  id: string;
  startMinute: number;
  endMinute: number;
  location: "InPerson" | "Remote";
};

export type WhDay = {
  dayOfWeek: number;
  segments: WhSegment[];
};

export type SubCalendarDTO = {
  id: string;
  summary: string;
  primary: boolean;
  color: string | null;
  enabled: boolean;
  /** The viewer can create/edit events here (accessRole owner/writer) — the
   *  composer only offers writable calendars as destinations. */
  writable?: boolean;
};

export type CalendarLinkDTO = {
  id: string;
  provider: "Google" | "Outlook";
  externalEmail: string;
  displayName: string | null;
  enabled: boolean;
  primary: boolean;
  syncError: string | null;
  // null when the upstream list call failed; the UI shows a degraded card.
  subCalendars: SubCalendarDTO[] | null;
};

export type GroupOption = {
  id: string;
  name: string;
  // Resolved members for this group at load time (either explicit static list
  // or the resolved Dynamic membership). The picker treats both uniformly.
  memberIds: string[];
  // Derived from dynamicQuery ("project:<id>") for system-managed project
  // groups (see ensureProjectGroup in ~/lib/groups.ts). Lets the Schedule
  // Meeting form prefill the Project picker when such a group is selected.
  projectId: string | null;
  // Stable identifier for system groups (e.g. "core"). Lets the meeting form
  // mark a meeting as a Core meeting when the Core group is invited, instead of
  // a manual checkbox.
  systemKey: string | null;
  // False when the viewer can't file notes in this group's space (Core's, or a
  // project they are not on). Absent means no restriction.
  canFile?: boolean;
};

/** A mentee the viewer mentors this term, for suggesting the pair's notebook on a 1:1. */
export type MentorPairOption = { menteeId: string; menteeName: string };

export type UserOption = {
  id: string;
  firstName: string;
  lastName: string;
  daliEmail: string | null;
  photoUrl?: string | null;
};

export type ProjectOption = { id: string; name: string };

// ── Classes this term ────────────────────────────────────────────────────────

/** One resolved weekly meeting pattern of a class (the main block or its
 *  x-hour). Mirrors PeriodMeeting in dartmouth-periods.ts; days use getDay(). */
export type ClassMeetingDTO = {
  kind: "main" | "xhour";
  days: number[];
  startMin: number;
  endMin: number;
  location?: string | null;
  startDate?: string;
  endDate?: string;
};

export type ClassPendingChangeDTO = {
  kinds: ("time" | "room" | "dates")[];
  summary: string;
  offeringFingerprint: string;
};

/** A member's class this term, for the manager list. */
export type MemberClassDTO = {
  id: string;
  title: string;
  /** Dartmouth period code when picked from the schedule; null for custom. */
  periodCode: string | null;
  meetings: ClassMeetingDTO[];
  location: string | null;
  storage: "Google" | "Local";
  /** Google destination pointers, so the manager can pre-select the same
   *  calendar when editing. Null for Local classes. */
  linkId: string | null;
  calendarId: string | null;
  /** Where it lives, e.g. "Google · Classes" or "In DALI only". */
  destinationLabel: string;
  /** The term this class belongs to (used for multi-term filtering in the modal). */
  termId: string;
  // Timetable section this class was autofilled from (provenance; null for a
  // manually-entered class). Lets the manager re-populate the picked section on edit.
  offeringCrn: string | null;
  subject: string | null;
  courseNumber: string | null;
  section: string | null;
  /** How the stored class differs from the current section; null when it matches or the member kept their version. */
  pendingChange: ClassPendingChangeDTO | null;
  /** True when the class differs from the current section and the member chose to keep theirs. */
  kept: boolean;
  /** The X-hour this class can have, whether or not it's on the calendar; null when it has none. */
  xHour: ClassMeetingDTO | null;
  level: OfferingLevel | null;
  sectionType: string | null;
  /** The section's own dates (YYYY-MM-DD, Eastern) when they differ from the term's. */
  sectionDates: { startDate: string; endDate: string } | null;
};

/** One course-section hit from the timetable-autofill typeahead
 *  (GET /api/timetable/courses). Carries everything the composer needs to
 *  autofill the class and record which section was picked. */
export type CourseHitDTO = {
  crn: string;
  subject: string;
  number: string;
  section: string;
  /** Full catalog title when known, else the section's short name. */
  title: string;
  shortTitle: string | null;
  level: OfferingLevel | null;
  sectionType: string | null;
  periodCode: string | null;
  periodText: string | null;
  building: string | null;
  room: string | null;
  /** Instructor names joined for display (netids where a name is unknown). */
  instructor: string | null;
  instructors: OfferingInstructor[];
  crosslist: string | null;
  description: string | null;
  prerequisites: string | null;
  distributive: string | null;
  distributives: string[];
  worldCulture: string | null;
  sessions: OfferingSession[];
  startDate: string | null;
  endDate: string | null;
  /** Seat cap; null when unlimited or unknown. */
  enrollLimit: number | null;
};

/** A destination the add-class form can target. `local` renders in DALI only;
 *  the Google kinds write real recurring events to a linked account. */
export type ClassDestinationDTO =
  | { kind: "local"; label: string }
  | { kind: "google-dedicated"; linkId: string; label: string }
  | { kind: "google-primary"; linkId: string; label: string }
  | { kind: "google-calendar"; linkId: string; calendarId: string; label: string };

export type TimeEntryDTO = {
  id: string;
  source: "Meeting" | "Manual";
  scheduledMeetingId: string | null;
  /** Which occurrence of that meeting the hours are for (ISO). */
  occurrenceStart: string | null;
  /** The calendar event these hours were logged against ("count this as work"),
   *  when there is one. The grid draws that event's block with a role accent
   *  instead of drawing this entry as a second, overlapping block. */
  sourceEventId: string | null;
  manualBlockId: string | null;
  meetingNotePageId: string | null;
  assignmentType: RoleInstance["assignmentType"] | null;
  roleRefId: string | null;
  projectId: string | null;
  date: string;
  hours: number;
  note: string | null;
  // Set when this entry has a precise time range (meeting-sourced, or a
  // manual entry created by dragging on the Timesheet week grid). Null for
  // entries added via the plain date+hours form — those don't render as a
  // grid block.
  startTime: string | null;
  endTime: string | null;
};

/** One invitee row in an event's detail popover, from either source. */
export type EventAttendeeDTO = {
  name: string;
  status: RsvpStatus;
  organizer?: boolean;
  optional?: boolean;
  /** The guest's address, when Google has one. */
  email?: string;
  /** Set when the guest is a DALI member; the name is then their full name. */
  photoUrl?: string | null;
};

/** An outbound link on an event's detail popover. `kind` decides how it is
 *  drawn — the join link is the card's primary action, the rest are quiet rows —
 *  so the popover doesn't have to recognise links by their label text. */
export type EventLinkDTO = {
  label: string;
  href: string;
  kind?: "video" | "notes" | "source";
};

/** The viewer's own answer to an invite, in the vocabulary the popover shows.
 *  "Pending" is Google's needsAction — invited, hasn't replied. */
export type RsvpStatus = "Accepted" | "Declined" | "Tentative" | "Pending";

/** The DALI meeting behind a Google event, matched on ScheduledMeeting
 *  .externalEventId. Carries what the detail popover offers beyond the Google
 *  event itself: the meeting page, its notes doc, and the two per-viewer
 *  toggles — all for the one occurrence this event is. */
export type EventBookingDTO = {
  id: string;
  linkId: string;
  linkTitle: string;
  artSalt: string | null;
  guestName: string;
  guestEmail: string;
  note: string | null;
};

export type RepeatTermDTO = { code: string; startDate: string; endDate: string };

export type EventMeetingDTO = {
  meetingId: string;
  /** Confirmed bookings (from a booking link) the viewer hosts on this meeting. */
  bookings?: EventBookingDTO[];
  /** Which occurrence of the meeting this event is (its original start, ISO).
   *  Notes, attendance and logged hours are all kept per occurrence. */
  occurrenceStart: string;
  /** This occurrence's notes doc. */
  notePageId: string | null;
  /** The meeting's linked whiteboard, when it has one (whiteboard flag). */
  whiteboardPageId: string | null;
  /** The meeting already records a type (e.g. it has a note): an added
   *  whiteboard reuses it and skips the About/type step. */
  hasType: boolean;
  /** Whether DALI pushed the Google event or only tracked it. A tracked
   *  meeting's cancel reads "Stop tracking": the Google event isn't DALI's to delete. */
  googleEventOrigin: "Created" | "Tracked" | null;
  /** A tracked meeting's blocked-edit copy, and whether edits can pass through
   *  to Google for anyone whose own Google account can edit the event. */
  trackedEdit?: { message: string; passThrough: boolean };
  /** Whether the viewer already has a TimeEntry for this meeting. */
  onTimesheet: boolean;
  isCoreMeeting: boolean;
  /** Core only; the Add note and whiteboard permissions derive from it. */
  canMarkCoreMeeting: boolean;
  /** Whether the viewer (organizer or Core) may add a notes doc to a meeting
   *  that doesn't have one yet — gates the popover's "Add meeting notes"
   *  affordance. Moot once `notePageId` is set. */
  canAddNote: boolean;
  /** The meeting already keeps notes, so this occurrence's doc can be made on
   *  the spot — by anyone in the meeting, with no type to pick. */
  canOpenNote: boolean;
  /** Same authority as canAddNote, for the "Add whiteboard" affordance. Moot
   *  once `whiteboardPageId` is set. */
  canAddWhiteboard: boolean;
  /** Whether the viewer (organizer or Core) may invite more people to the
   *  meeting — including after it has happened. Gates the popover's "Invite". */
  canInvite: boolean;
  /** "Weekly on Thursday · no end date", for a recurring meeting. */
  repeatLine?: string;
  /** Set for a manager when this series outlived the term it started in. */
  endNotice?: { termCode: string; message: string };
  /** Route the toggles post to. Unset means the current route, which is right
   *  on the calendar page; a page that shows the same popover without owning
   *  the calendar action names "/calendar" here. */
  actionPath?: string;
};

/**
 * How the viewer answers this invite. Google events on the calendar page
 * answer through Google directly (`google`), against their own copy of the
 * event. A DALI meeting drawn from the database has no
 * such copy to hand, so it answers through its invite notification
 * (`notification`), whose endpoint pushes the same answer on to Google using
 * the organizer's link.
 */
export type EventRsvpTarget =
  | {
      via: "google";
      status: RsvpStatus;
      eventId: string;
      linkId: string;
      calendarId: string | null;
      /** Master id when this is one instance of a series — a DALI meeting
       *  records the master, so the mirror back to its invite needs it. */
      recurringEventId: string | null;
      iCalUID?: string | null;
    }
  | { via: "notification"; status: RsvpStatus; notificationId: string };

/** One external (Google/Outlook) event for display, from events.list. Carries
 *  CRUD identity (eventId/linkId/writable) so the calendar can edit/delete
 *  Google events it's allowed to. */
export type ExternalEventDTO = {
  startIso: string;
  endIso: string;
  title: string;
  color: string | null;
  /** The linked sub-calendar this event came from, so the Calendars popover
   *  can hide individual calendars on the grid (client-side display only). */
  calendarId?: string | null;
  // ── Google Calendar CRUD identity ──
  /** The Google event id — target of edit/delete. */
  eventId?: string | null;
  /** Which UserCalendarLink this event belongs to (for the write token). */
  linkId?: string | null;
  /** Date-only (all-day) event — rendered in the all-day band, not the grid. */
  allDay?: boolean;
  /** The viewer can edit/delete this event (calendar accessRole owner/writer,
   *  and not Outlook). Gates all write affordances. */
  writable?: boolean;
  /** Master event id when this is one instance of a recurring event. */
  recurringEventId?: string | null;
  /** Google's shared id for the event and its series; how an action finds the DALI meeting behind it. */
  iCalUID?: string | null;
  // ── In-app (DALI) block editing ──
  /** When set, this "event" is a ManualBlock edited through the same composer —
   *  its writes target the block (destination = local), not Google. */
  manualBlockId?: string | null;
  isWork?: boolean;
  assignmentType?: RoleInstance["assignmentType"] | null;
  roleRefId?: string | null;
  /** The block's timesheet description (distinct from the event description). */
  workNote?: string | null;
  description?: string;
  location?: string;
  organizerName?: string;
  attendees?: EventAttendeeDTO[];
  /** { label, href } pairs for the detail popover (Meet link, Google page). */
  links?: EventLinkDTO[];
  /** The viewer's own response, when they're a guest on this event. Undefined
   *  means they aren't invited (their own event, or a calendar they only
   *  watch), and the popover offers no RSVP. */
  rsvp?: RsvpStatus;
  /** Set when this Google event is a DALI meeting. */
  meeting?: EventMeetingDTO;
  /** True when this event has no DALI meeting behind it and the viewer may
   *  give it one — Core on the lab's general calendar, or a member on an event
   *  they organize or are a guest on. Drives the popover's
   *  "Track in DALI" action, which is what unlocks a note and attendance for
   *  events authored in Google rather than in DALI. */
  canTrackAsMeeting?: boolean;
  /** A ghost drawn for a write still in flight; not a real event yet. */
  pending?: boolean;
};

/** The lab directory for participant pickers (GET /api/calendar/participants). */
export type ParticipantOptions = {
  groups: GroupOption[];
  users: UserOption[];
  mentorPairs: MentorPairOption[];
};

export type LoaderData = {
  timezone: string;
  defaultEventBufferMin: number;
  workingHours: WhDay[];
  // True once the user has saved any working-hours state (even "all off"). The
  // client uses this to (a) show the master toggle as off for brand-new users
  // and (b) seed the full week on first edit so unsaved defaults aren't lost.
  hasPersistedWorkingHours: boolean;
  calendarLinks: CalendarLinkDTO[];
  generalCalendar: GeneralCalendarState;
  generalCalendarName: string;
  weekStartIso: string;
  weekEndIso: string;
  // The unified screen's active view + the exact range the loader fetched for
  // it. `weekStartIso`/`weekEndIso` stay the containing-week window for the
  // legacy three-tab grids; `rangeStartIso`/`rangeEndIso` widen to the month in
  // month view (and narrow to the day in day view). Equal to the week window in
  // week view, so the legacy path is unchanged.
  view: CalendarView;
  rangeStartIso: string;
  rangeEndIso: string;
  /** The window `externalEvents` and `timeEntries` were read for; any range inside it draws without a reload. */
  fetchStartIso: string;
  fetchEndIso: string;
  // External (Google) events for display: real titles + per-calendar colour,
  // straight from events.list (not the merged availability intervals, which
  // drop titles). Manual blocks render separately from data.manualBlocks.
  externalEvents: ExternalEventDTO[];
  ingestionError: string | null;
  /** True when the viewer is an admin impersonating this member: their Google
   *  layers are withheld (externalEvents is empty and no token was minted
   *  against their account), so the grid says so rather than implying an empty
   *  calendar. Lab-native layers are unaffected. */
  googleHidden: boolean;
  /** False on the portal calendar, which withholds the lab's member directory. */
  hasDirectory: boolean;
  currentUserId: string;
  myRoles: RoleInstance[];
  timeEntries: TimeEntryDTO[];
  /** Core, Admin, or Instructor — can enable Self check-in (QR) on meetings. */
  canSetSelfCheckIn: boolean;
  /** Core — can mark a meeting as a Core meeting . */
  canMarkCoreMeeting: boolean;
  // Classes this term. classTerm names the current/default term; classTerms is
  // the selectable set (current + upcoming) for the term picker in the modal;
  // memberClasses feeds the manager (all current+upcoming terms);
  // classDestinations are the add form's target options (any linked Google calendars).
  /** Every term, for the repeat field's "End of term" default. */
  repeatTerms: RepeatTermDTO[];
  classTerm: { id: string; code: string } | null;
  classTerms: { id: string; code: string }[];
  memberClasses: MemberClassDTO[];
  /** Selectable terms the member marked "Not taking classes". */
  notTakingClassTermIds: string[];
  /** The same flag for classTerm. */
  notTakingClasses: boolean;
  classDestinations: ClassDestinationDTO[];
  // defaultEventDest is the last-used write calendar (from the dali_event_dest
  // cookie), "linkId:calendarId".
  // Whether the user opted into mirroring their timesheet to a "DALI Timesheet"
  // Google calendar (Phase 3). Drives the Calendars panel toggle's saved state.
  timesheetGoogleSync: boolean;
  defaultEventDest: string | null;
  /** New-event default length in minutes (dali_event_duration cookie; 60 when
   *  unset). Used by quick-create and a single click on the grid. */
  defaultEventDurationMin: number;
  /** The viewer's booking links for the sidebar; absent when the booking-links flag is off. */
  bookingLinks?: { id: string; title: string; artSalt: string | null; paused: boolean; url: string }[];
};

/** A positioned block on the week/day grid. Every layer builder emits these. */
export type EventBlock = {
  startHour: number;
  duration: number;
  label: string;
  /** Tailwind classes for the colored body (bg + text). */
  className: string;
  /** Arbitrary hex background (e.g. a Google calendar colour). Overrides the
   *  className background when set; text flips to a readable on-colour shade. */
  bgColor?: string;
  /** Border color class for the outer wrapper (defaults to matching the body). */
  borderClassName?: string;
  /** The viewer is a guest here and hasn't answered yet. Drawn hollow — border
   *  and theme ink, no fill — the way Google Calendar marks an invitation you
   *  haven't accepted, declined or marked maybe. Kept separate from `rsvp`,
   *  which exists to *write* an answer back and so is only set where there's a
   *  control to write it with. */
  unanswered?: boolean;
  /** Drawn faded and inert: the write that creates it hasn't landed yet. */
  pending?: boolean;
  /** The timesheet roles whose hours this block shows ("Type:id"), so hovering
   *  a role in the rail can pick out its blocks. */
  roleKeys?: string[];
  /** Faded back while another role is highlighted. */
  dimmed?: boolean;
  /** Background tint for the buffer strip + frame (e.g. "bg-accent-coral/25"). */
  bufferClassName?: string;
  /** Hours of buffer above the event body. */
  bufferBefore?: number;
  /** Hours of buffer below the event body. */
  bufferAfter?: number;
  /** An all-day event folded into the month/agenda EventBlock map (those views
   *  have no all-day band). Renders as a full-width chip / an "All day" row
   *  rather than a time-positioned block. */
  allDay?: boolean;
  location?: string;
  description?: string;
  organizerName?: string;
  /** Invitees + their response, shown in the click-opened detail popover. */
  attendees?: EventAttendeeDTO[];
  /** Outbound links for the popover (video call, source calendar, notes). */
  links?: EventLinkDTO[];
  /** When set, the block is clickable (e.g. Timesheet entries opening an edit
   *  popover). Stops the mousedown from bubbling to the column's drag-select
   *  handler so a click doesn't also start a new drag selection. */
  onClick?: () => void;
  /** When set, the event's detail popover shows an "Edit" action — a writable
   *  Google event or in-app block. Opens the
   *  composer, anchored to the block's on-screen rect (passed through so the
   *  composer pops up next to the event, Google-Calendar style). */
  onEdit?: (anchor?: DOMRect) => void;
  /** Why Edit is unavailable (a tracked Google event); the popover shows Edit
   *  disabled with this as its tooltip, and the block can't be dragged. */
  editLockedReason?: string;
  /** Detail-popover "Duplicate" — clones this event into a fresh composer
   *  (create mode) anchored to the block. */
  onDuplicate?: (anchor?: DOMRect) => void;
  /** Detail-popover "Delete" — removes the event. Recurring events route through
   *  the composer (for the this/following/all scope prompt); the caller decides. */
  onDelete?: () => void;
  /** Which calendar this event lives on ("DALI calendar", a Google account +
   *  sub-calendar) — shown as a source line in the detail popover. */
  calendarLabel?: string;
  /** A recurring-series instance — the detail popover routes its Delete through
   *  the composer so the this/following/all scope prompt is shown. */
  recurring?: boolean;
  /** When set, the block can be dragged to move (whole block, keeping duration)
   *  or resized by its top/bottom edges; fires on drop with the new start/end
   *  hours. A body-move can also cross day columns — `dayIdx` is the target
   *  column when it changed (omitted for a resize / same-day move). Writable
   *  Google events + in-app blocks. */
  onMoveResize?: (startHour: number, endHour: number, dayIdx?: number) => void;
  /** When this on-grid event (a meeting or manual block) is *also* logged as
   *  work, the role accent shown ON the block — a right-edge stripe in the role
   *  colour + "logged Nh" — instead of drawing a duplicate logged-time block on
   *  top of it. `color` is a CSS colour (the role palette's `dot`). */
  loggedAccent?: { color: string; hours: number; incomplete?: boolean };
  /** Timesheet only: this block's logged time can't be submitted as it stands —
   *  no role to bill it to, or no note saying what the work was. Draws a "!"
   *  badge on the block; the string is the reason ("Missing a role"). */
  issue?: string;
  /** Set when this block is a DALI meeting: the detail popover adds its
   *  meeting page, its notes doc, and the per-viewer timesheet / Core toggles. */
  meeting?: EventMeetingDTO;
  /** Set on an external event with no DALI meeting behind it that the viewer
   *  may track — carries the identity the action posts back. */
  trackable?: {
    eventId: string;
    recurringEventId: string | null;
    linkId: string;
    calendarId: string;
    /** Same convention as EventMeetingDTO.actionPath: unset posts to the
     *  current route, which is right on the calendar page. */
    actionPath?: string;
  };
  /** Set on a Google event with no video link that the viewer may add one to. */
  addMeet?: {
    eventId: string;
    recurringEventId: string | null;
    iCalUID: string | null;
    linkId: string;
    calendarId: string;
  };
  /** Set when the viewer is a guest: the detail popover offers Going / Maybe /
   *  Can't go. Carries the identity the write needs — see EventRsvpTarget. */
  rsvp?: EventRsvpTarget;
};

// Group availability (POST /api/calendar/group-availability) — shared by the
// scheduling grid and the useGroupAvailability hook.
export type GroupAvailDay = {
  dayKey: string;
  dayOfWeek: number;
  dayOfMonth: number;
  matches: { startHour: number; durationHours: number }[];
  busy: { startHour: number; durationHours: number }[];
  /** Hours when every participant is inside their working hours. */
  working: { startHour: number; durationHours: number }[];
};

export type PerUserFree = {
  userId: string;
  free: { startIso: string; endIso: string }[];
  working: { startIso: string; endIso: string }[];
  /** False when the user has no linked calendar (or a failed sync): their
   *  availability is unknown, not free. See computeUserFreeBusy. */
  hasCalendar: boolean;
  calendarError: boolean;
};

// `perUser` is omitted by the partner-portal aggregate endpoint
// (/api/partner/availability) — it resolves participants server-side and
// never reveals a per-person breakdown to the partner. ScheduleWeekGrid
// renders an aggregate-only view (from `days`) when it's absent.
export type GroupAvailResponse = { days: GroupAvailDay[]; perUser?: PerUserFree[] };

// The subset of LoaderData that CreateEventModal needs to run in
// `mode="meeting-only"` outside the calendar route (e.g. the partner CRM's
// interview scheduler, mounted from /api/scheduling-data). The calendar route
// adds the participant lists it fetches after load.
export type SchedulingData = ParticipantOptions & Pick<
  LoaderData,
  | "workingHours"
  | "hasPersistedWorkingHours"
  | "calendarLinks"
  | "timezone"
  | "currentUserId"
  | "defaultEventBufferMin"
  | "canSetSelfCheckIn"
  | "canMarkCoreMeeting"
  | "myRoles"
  | "weekStartIso"
  | "defaultEventDest"
  | "repeatTerms"
>;
