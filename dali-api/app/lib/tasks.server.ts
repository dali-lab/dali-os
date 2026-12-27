import { taskHref } from "~/lib/task-href";
import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { getOpenCycles, type ActiveCycle } from "~/hiring/lib/cycles";
import { applicantDeadline } from "~/hiring/lib/domain-windows";
import { applicantGroup } from "~/hiring/lib/applicant-groups.server";
import { ONBOARDING_EVENT_TYPE } from "~/members/lib/welcome.server";
import { fullName } from "~/lib/display";
import { decodeCursor, keysetAfter, keysetPage } from "~/lib/pagination";
import {
  NOT_CANCELLED_MEETING,
  STALE_AFTER_EVENTS,
  liveMeetingPingClauses,
} from "~/lib/notifications.server";
import {
  OPEN_WORK_STATUSES,
  type ProjectWorkItem,
} from "~/lib/project-work";
import { PROJECT_WORK_EVENT_TYPES, isProjectWorkEvent } from "~/lib/notification-events";

// A "task" (todo) is any unread notification — every NotificationKind counts.
// The Tasks sidebar, Home attention banner, and sidebar count all read this
// single predicate so they never disagree. Reading a notification (opening its
// link, submitting the attached form, or hitting "mark all read") clears it
// from tasks. Meeting invites are the exception: they only clear once the
// recipient RSVPs (Accept/Maybe/Decline), and they drop off automatically once
// the meeting is Cancelled or — for a one-off — once it has already happened;
// see TASK_WHERE. Meeting reminders ("Starting soon") are dismissible like any
// other ping, and also drop off once their occurrence time (dueAt) has passed.
//
//   MeetingInvite + scheduledMeetingId → "meeting"  (carries RSVP target)
//   kind === MeetingReminder           → "reminder" (calendar fan-out)
//   kind === SystemAnnouncement        → "announcement" (admin-sent; may have form)
//   everything else                    → "general"
//
// `dueAt` is the deadline chip on the Home banner. Sources, in order:
//   - MeetingInvite / MeetingReminder: the meeting's selectedAt
//   - SystemAnnouncement: Notification.dueAt (admin-set)
//   - General: Notification.dueAt if present, else null
//
// `link` is where acting on the task takes you, preferring an attached form's
// fill page (announcement-todos) over the notification's own link.
//
// Interview-assignment notifications carry an `interviewAssignmentId`. They
// drop out of tasks the moment the assignment is no longer Active (decline /
// replace) or the interview is no longer Scheduled (cancel / complete) — see
// TASK_WHERE below. Notifications NOT linked to an assignment are unaffected.

export type Task = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  source: "meeting" | "reminder" | "announcement" | "general";
  // Registry event (notification-events.ts); null for the synthetic
  // apply-to-cycle task, which has no notification row.
  eventType: string | null;
  dueAt: string | null;
  // True when the task clears by completing its own action: RSVPing a meeting
  // invite or submitting an attached form. Those carry their own
  // mark-as-read, so they get no Confirm button. Everything else — including
  // tasks that merely link somewhere (interview assignments, a General
  // notification with a link) — is false: opening the link doesn't mean the
  // user is done, so the UI offers a "Confirm" button that marks it read.
  hasAction: boolean;
  // True for a self-clearing form todo (isSelfClearingFormTodo): it clears on
  // submit and so carries no plain "Mark as read", but a recipient who won't
  // (or can't) fill it shouldn't be stuck with it forever. The UI offers a
  // "Dismiss" button that POSTs `intent=dismiss` after a confirm — the one
  // escape hatch the read endpoint honors for these rows.
  formTodo: boolean;
};

// Server-derived display state for a single notification row. Mirrors the
// liveness rules that gate Tasks (see resolveNotificationState).
export type NotificationState =
  | "Open" // unread, still actionable
  | "Submitted" // self-clearing form task that was completed (readAt set via submit)
  | "Cleared" // read normally (mark-read / mark-all / RSVP)
  | "Cancelled" // linked meeting Cancelled or interview assignment no longer Active
  | "Expired"; // had a dueAt that has passed while still unread

// The liveness facts resolveNotificationState needs from one fetched row.
// Mirror this `select` in every caller so the resolver has what it needs.
export type NotifLiveness = {
  kind: string;
  eventType: string;
  createdAt: Date;
  readAt: Date | null;
  dueAt: Date | null;
  formId: string | null;
  scheduledMeetingId: string | null;
  scheduledMeeting: {
    status: string;
    selectedAt: Date | null;
    recurrenceRule: string | null;
  } | null;
  interviewAssignment: { status: string; interview: { status: string } } | null;
};

// Single source of truth for "what state is this notification in", shared by
// the tasks loader and the history view. Mirrors the liveness rules that were
// inline in TASK_WHERE (the Cancelled-meeting and inactive interview-assignment
// branches) so the two surfaces never disagree.
//
// TASK_WHERE *hides* the Cancelled/inactive rows from live surfaces; History
// keeps them and renders this state as an annotation instead.
export function resolveNotificationState(
  n: NotifLiveness,
  now = new Date(),
): NotificationState {
  const meetingDead =
    !!n.scheduledMeetingId && n.scheduledMeeting?.status === "Cancelled";
  const assignmentDead =
    n.interviewAssignment != null &&
    (n.interviewAssignment.status !== "Active" ||
      n.interviewAssignment.interview.status !== "Scheduled");
  if (meetingDead || assignmentDead) return "Cancelled";

  if (n.readAt) {
    // A completed self-clearing form task reads as "Submitted", not "Cleared",
    // and links to its submission rather than re-opening the form.
    if (n.formId) return "Submitted";
    return "Cleared";
  }

  if (n.eventType !== "task.due_reminder" && n.dueAt && n.dueAt.getTime() < now.getTime()) return "Expired";
  if (hiddenFromLiveSurfaces(n, now)) return "Expired";
  return "Open";
}

// The in-memory twin of liveMeetingPingClauses, for rows already fetched.
function hiddenFromLiveSurfaces(n: NotifLiveness, now: Date): boolean {
  const t = now.getTime();
  const meeting = n.scheduledMeeting;
  if (n.kind === "MeetingReminder" && !n.dueAt && meeting?.selectedAt && meeting.selectedAt.getTime() <= t) {
    return true;
  }
  if (
    n.kind === "MeetingInvite" &&
    n.scheduledMeetingId &&
    meeting &&
    !meeting.recurrenceRule &&
    meeting.selectedAt &&
    meeting.selectedAt.getTime() <= t
  ) {
    return true;
  }
  return STALE_AFTER_EVENTS.some(
    ([eventType, ms]) => n.eventType === eventType && n.createdAt.getTime() <= t - ms,
  );
}

// A form-backed todo is self-clearing: submitting the form marks it read
// (closeFormTodos / closeEducationFormTodos), exactly like a meeting invite
// clears only on RSVP. Opening its link — from the sidebar tile, a desktop
// banner, or "mark all read" — must NOT clear it, or an unfilled form silently
// leaves Tasks and shows up in History as "Submitted".
//
// The shape mirrors the `formLink` rule in listOpenTasks: only a published form
// with a public token has a fill page, so a notification whose form can't be
// filled stays plainly dismissible rather than stranded. `SystemAnnouncement`
// matches what the closers actually reopen — anything else would never clear.
export const SELF_CLEARING_FORM_TODO = {
  kind: "SystemAnnouncement",
  isTodo: true,
  form: { is: { published: true, publicToken: { not: null } } },
} satisfies Prisma.NotificationWhereInput;

/** Row-level twin of SELF_CLEARING_FORM_TODO, for single-notification checks. */
export function isSelfClearingFormTodo(n: {
  kind: string;
  isTodo: boolean;
  form: { published: boolean; publicToken: string | null } | null;
}): boolean {
  return (
    n.kind === "SystemAnnouncement" &&
    n.isTodo &&
    !!n.form?.published &&
    !!n.form.publicToken
  );
}

const TASK_WHERE = (
  userId: string,
  now = new Date(),
): Prisma.NotificationWhereInput => ({
  recipientUserId: userId,
  readAt: null,
  // A meeting-invite notification drops off Tasks the moment its meeting is
  // Cancelled — no fan-out delete needed. Notifications not tied to a meeting
  // (the common case) pass via the `null` branch. The staleness hides (a
  // reminder whose occurrence has started, an un-RSVP'd invite to a meeting
  // that already happened, an assignment to an interview the member is no
  // longer on) are shared with the inbox path so the sidebar count and the
  // desktop dock badge can't disagree — see liveMeetingPingClauses.
  AND: [NOT_CANCELLED_MEETING, ...liveMeetingPingClauses(now)],
});

/** Count of open tasks for a user. Cheap — used by the sidebar poller. */
export async function countOpenTasks(userId: string, request?: Request): Promise<number> {
  const [notifs, applyTasks] = await Promise.all([
    prisma.notification.count({ where: TASK_WHERE(userId) }),
    getInternalCycleApplyTasks(userId, request),
  ]);
  return notifs + applyTasks.length;
}

/** Open tasks outside the Tasks area: what the General tab holds. */
export async function countOpenGeneralTasks(userId: string, request?: Request): Promise<number> {
  const [notifs, applyTasks] = await Promise.all([
    prisma.notification.count({
      where: { AND: [TASK_WHERE(userId), { eventType: { notIn: PROJECT_WORK_EVENT_TYPES } }] },
    }),
    getInternalCycleApplyTasks(userId, request),
  ]);
  return notifs + applyTasks.length;
}

type MemberApplicants = "Interns" | "LabMembers";

const APPLY_TASK_COPY: Record<MemberApplicants, { draft: string; apply: string }> = {
  Interns: {
    draft: "Continue your fellowship application",
    apply: "Apply to the fellowship",
  },
  LabMembers: {
    draft: "Continue your Core application",
    apply: "Apply to Core",
  },
};

/**
 * Synthetic "apply to <cycle>" tasks: one per Open Interns or Lab members cycle
 * the user is eligible for + hasn't finished (several can be open at once).
 * These are not Notification rows — they're derived state, so they persist in
 * the attention banner across reloads until the user submits or withdraws.
 */
export async function getInternalCycleApplyTasks(userId: string, request?: Request): Promise<Task[]> {
  const groups: MemberApplicants[] = ["Interns", "LabMembers"];
  const perGroup = await Promise.all(
    groups.map(async (applicants) => {
      const cycles = await getOpenCycles({ applicants });
      if (cycles.length === 0) return [];
      if (!(await applicantGroup(applicants, "").eligible!(userId))) return [];
      return Promise.all(cycles.map((c) => getInternalCycleApplyTask(userId, applicants, c)));
    }),
  );
  return perGroup.flat().filter((t): t is Task => t != null);
}

async function getInternalCycleApplyTask(
  userId: string,
  applicants: MemberApplicants,
  cycle: ActiveCycle,
): Promise<Task | null> {
  const app = await prisma.application.findFirst({
    where: { userId, applicationCycleId: cycle.id },
    select: {
      id: true,
      statusUpdates: { orderBy: { createdAt: "desc" }, take: 1, select: { newStatus: true, createdAt: true } },
      domainApplications: { where: { selected: true }, select: { domainId: true } },
    },
  });
  const status = app?.statusUpdates[0]?.newStatus ?? null;
  if (status === "Submitted" || status === "Withdrawn") return null;

  const isDraft = status === "Draft";
  const copy = APPLY_TASK_COPY[applicants];
  return {
    id: `${applicants.toLowerCase()}-apply-${cycle.id}`,
    title: isDraft ? copy.draft : copy.apply,
    body: cycle.name,
    link: applicantGroup(applicants, cycle.id).portalPath,
    createdAt: (app?.statusUpdates[0]?.createdAt ?? new Date()).toISOString(),
    source: "general",
    eventType: null,
    dueAt:
      applicantDeadline(cycle.domains, cycle, app?.domainApplications.map((da) => da.domainId))?.toISOString() ?? null,
    // Clears by self-action (submit / withdraw in the portal) — no Confirm button.
    hasAction: true,
    formTodo: false,
  };
}

export const TASKS_PAGE_SIZE = 50;

export interface TasksPage<T> {
  items: T[];
  nextCursor: string | null;
}

const myProjectTasksWhere = (userId: string): Prisma.TaskWhereInput => ({
  assignees: { some: { userId } },
  status: { in: [...OPEN_WORK_STATUSES] },
  archivedAt: null,
  project: { status: { not: "Archived" } },
});

/** How many open project tasks are assigned to a user. */
export function countMyProjectTasks(userId: string): Promise<number> {
  return prisma.task.count({ where: myProjectTasksWhere(userId) });
}

// dueAt is nullable, so this list pages by offset: the cursor is the number of
// rows to skip. `id` is the last sort key so equal deadlines keep one order.
export function parseOffsetCursor(raw: string | null | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** One page of open project tasks assigned to a user, soonest deadline first. */
export async function listMyProjectTasksPage(
  userId: string,
  { cursor = null, limit = TASKS_PAGE_SIZE }: { cursor?: string | null; limit?: number } = {},
): Promise<TasksPage<ProjectWorkItem>> {
  const skip = parseOffsetCursor(cursor);
  const rows = await prisma.task.findMany({
    where: myProjectTasksWhere(userId),
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }],
    skip,
    take: limit + 1,
    select: {
      id: true,
      title: true,
      status: true,
      dueAt: true,
      activityAt: true,
      projectId: true,
      project: { select: { name: true, kind: true } },
    },
  });
  const items = rows.slice(0, limit).map((t) => ({
    id: t.id,
    title: t.title,
    projectId: t.projectId,
    projectName: t.project.name,
    status: t.status as ProjectWorkItem["status"],
    dueAt: t.dueAt?.toISOString() ?? null,
    activityAt: t.activityAt.toISOString(),
    link: taskHref({ id: t.id, projectId: t.projectId, projectKind: t.project.kind }),
  }));
  return { items, nextCursor: rows.length > limit ? String(skip + limit) : null };
}

/** Open project tasks assigned to a user, soonest deadline first (first page). */
export async function listMyProjectTasks(userId: string): Promise<ProjectWorkItem[]> {
  return (await listMyProjectTasksPage(userId)).items;
}

/** The true project-task total, given the first page (a count only when more exist). */
export async function projectTasksTotal(userId: string, page: TasksPage<ProjectWorkItem>): Promise<number> {
  return page.nextCursor ? countMyProjectTasks(userId) : page.items.length;
}

/**
 * One page of open tasks for a user, newest first, with deadlines resolved.
 * The synthetic apply-to-cycle tasks lead the first page only; they are not
 * Notification rows, so they sit outside the keyset.
 */
export async function listOpenTasksPage(
  userId: string,
  {
    cursor: rawCursor = null,
    limit = TASKS_PAGE_SIZE,
    request,
  }: { cursor?: string | null; limit?: number; request?: Request } = {},
): Promise<TasksPage<Task>> {
  const cursor = decodeCursor(rawCursor);
  const [fetched, applyTasks] = await Promise.all([
    prisma.notification.findMany({
      where: cursor ? { AND: [TASK_WHERE(userId), keysetAfter("createdAt", cursor)] } : TASK_WHERE(userId),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: {
        id: true,
        kind: true,
        eventType: true,
        isTodo: true,
        title: true,
        body: true,
        link: true,
        dueAt: true,
        createdAt: true,
        readAt: true,
        formId: true,
        scheduledMeetingId: true,
        occurrenceStart: true,
        scheduledMeeting: { select: { selectedAt: true, status: true } },
        interviewAssignment: {
          select: { status: true, interview: { select: { status: true } } },
        },
        // Attached published form, if any — link the recipient straight to it.
        form: { select: { published: true, publicToken: true } },
      },
    }),
    cursor ? Promise.resolve([] as Task[]) : getInternalCycleApplyTasks(userId, request),
  ]);

  const page = keysetPage(fetched, limit, (n) => ({ at: n.createdAt.toISOString(), id: n.id }));
  const notifTasks = fetched
    .slice(0, limit)
    .map((n) => {
    // Only invites backed by a ScheduledMeeting get RSVP UI. A MeetingInvite
    // without scheduledMeetingId (e.g. a mis-tagged admin blast) is general.
    const source: Task["source"] =
      n.kind === "MeetingInvite" && n.scheduledMeetingId
        ? "meeting"
        : n.kind === "MeetingReminder"
          ? "reminder"
          : n.kind === "SystemAnnouncement"
            ? "announcement"
            : "general";

    const meetingDue = (n.occurrenceStart ?? n.scheduledMeeting?.selectedAt)?.toISOString() ?? null;
    const notifDue = n.dueAt ? n.dueAt.toISOString() : null;
    // Reminders stamp dueAt to the specific occurrence; prefer that over the
    // series selectedAt so recurring meetings show the right chip.
    const dueAt =
      n.kind === "MeetingReminder"
        ? notifDue ?? meetingDue
        : meetingDue ?? notifDue;

    // Authenticated fill route (not the public /f/ one): the recipient is a
    // logged-in user, and the authed submit is what marks this todo read so
    // the task clears + the count drops once they submit.
    const formLink =
      n.form?.published && n.form.publicToken
        ? `/forms/fill/${n.form.publicToken}`
        : null;

    // A self-clearing action — RSVP (meeting invite), an attached form, or the
    // onboarding task — marks the task read on its own, so no Confirm button. A
    // bare link doesn't count: opening it isn't the same as being done. The
    // onboarding task clears only when the member completes the profile form
    // (see submitMemberForm), so it must NOT offer a manual Confirm.
    // Meeting reminders carry scheduledMeetingId but clear by Confirm / mark-
    // read, not RSVP — only invites are self-clearing via the meeting link.
    const isOnboarding = n.eventType === ONBOARDING_EVENT_TYPE;
    const isMeetingInvite =
      n.kind === "MeetingInvite" && !!n.scheduledMeetingId;
    const hasAction = isMeetingInvite || !!formLink || isOnboarding;
    // A self-clearing form todo has no plain mark-read but is dismissible via
    // the confirm-gated `intent=dismiss` path — mirror the server predicate
    // exactly so the button only shows when the endpoint will honor it.
    const formTodo = isSelfClearingFormTodo({
      kind: n.kind,
      isTodo: n.isTodo,
      form: n.form,
    });

    return {
      id: n.id,
      title: n.title,
      body: n.body,
      link: formLink ?? n.link,
      createdAt: n.createdAt.toISOString(),
      source,
      eventType: n.eventType,
      dueAt,
      hasAction,
      formTodo,
    };
  });

  return { items: [...applyTasks, ...notifTasks], nextCursor: page.nextCursor };
}

/** Open tasks for a user, newest first, with deadlines resolved (first page). */
export async function listOpenTasks(userId: string, request?: Request): Promise<Task[]> {
  return (await listOpenTasksPage(userId, { request })).items;
}

/** The true open-task total, given the first page (a count only when more exist). */
export async function openTasksTotal(
  userId: string,
  page: TasksPage<Task>,
  request?: Request,
): Promise<number> {
  return page.nextCursor ? countOpenTasks(userId, request) : page.items.length;
}

/** The true General-tab task total, given the first page (a count only when more exist). */
export async function generalTasksTotal(
  userId: string,
  page: TasksPage<Task>,
  request?: Request,
): Promise<number> {
  return page.nextCursor
    ? countOpenGeneralTasks(userId, request)
    : page.items.filter((t) => !isProjectWorkEvent(t.eventType)).length;
}

export interface NotificationHistoryOptions {
  status?: "open" | "cleared" | "all"; // default "all"
  kind?: string; // NotificationKind filter
  q?: string; // title/body contains (case-insensitive)
  cursor?: { createdAt: string; id: string } | null; // keyset on (createdAt,id)
  limit?: number; // default 30, max 50
}

export type NotificationHistoryItem = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  sender: string | null;
  state: NotificationState;
  sentAt: string;
  clearedAt: string | null;
  link: string | null;
  // Present when this row is a MeetingInvite that still needs Accept/Decline.
  // History Open filter surfaces these with the same RSVP UI as Home / My tasks.
  canRsvp: boolean;
};

export interface NotificationHistoryResult {
  items: NotificationHistoryItem[];
  nextCursor: { createdAt: string; id: string } | null;
  counts: { open: number; cleared: number };
}

const HISTORY_SELECT = {
  id: true,
  kind: true,
  eventType: true,
  title: true,
  body: true,
  link: true,
  dueAt: true,
  readAt: true,
  createdAt: true,
  formId: true,
  scheduledMeetingId: true,
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  form: { select: { published: true, publicToken: true } },
  scheduledMeeting: { select: { status: true, selectedAt: true, recurrenceRule: true } },
  interviewAssignment: {
    select: { status: true, interview: { select: { status: true } } },
  },
} satisfies Prisma.NotificationSelect;

/**
 * Browsable notification/task history for a user. Unlike listOpenTasks /
 * listMyNotifications, only the open bucket applies the live-surface hides;
 * "all" and "cleared" return stale rows annotated via resolveNotificationState
 * so the user can see they existed.
 *
 * Keyset pagination on (createdAt desc, id desc) rides the existing
 * [recipientUserId, createdAt] index. `counts` are the open/cleared totals for
 * the (kind/q-filtered) result set, independent of the status bucket shown.
 */
export async function listNotificationHistory(
  userId: string,
  opts: NotificationHistoryOptions = {},
): Promise<NotificationHistoryResult> {
  const limit = Math.max(1, Math.min(opts.limit ?? 30, 50));
  const status = opts.status ?? "all";

  const base: Prisma.NotificationWhereInput = { recipientUserId: userId };
  if (opts.kind) base.kind = opts.kind as Prisma.NotificationWhereInput["kind"];
  if (opts.q) {
    base.OR = [
      { title: { contains: opts.q, mode: "insensitive" } },
      { body: { contains: opts.q, mode: "insensitive" } },
    ];
  }

  // status maps onto readAt only; Cancelled/Expired are derived for display,
  // not stored, so they fall under whichever readAt bucket they live in.
  const now = new Date();
  const openWhere: Prisma.NotificationWhereInput = {
    readAt: null,
    AND: [NOT_CANCELLED_MEETING, ...liveMeetingPingClauses(now)],
  };
  const statusWhere: Prisma.NotificationWhereInput =
    status === "open"
      ? openWhere
      : status === "cleared"
        ? { NOT: { readAt: null } }
        : {};

  // Keyset pagination on (createdAt, id).
  const cursorWhere: Prisma.NotificationWhereInput = opts.cursor
    ? {
        OR: [
          { createdAt: { lt: new Date(opts.cursor.createdAt) } },
          {
            createdAt: new Date(opts.cursor.createdAt),
            id: { lt: opts.cursor.id },
          },
        ],
      }
    : {};

  const where: Prisma.NotificationWhereInput = {
    AND: [base, statusWhere, cursorWhere],
  };

  const [rows, open, cleared] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1, // overfetch one to detect nextCursor
      select: HISTORY_SELECT,
    }),
    prisma.notification.count({ where: { AND: [base, openWhere] } }),
    prisma.notification.count({
      where: { AND: [base, { NOT: { readAt: null } }] },
    }),
  ]);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const items: NotificationHistoryItem[] = page.map((n) => {
    const state = resolveNotificationState(n, now);
    return {
      id: n.id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      sender: n.createdBy ? fullName(n.createdBy) || null : null,
      state,
      sentAt: n.createdAt.toISOString(),
      clearedAt: n.readAt ? n.readAt.toISOString() : null,
      // Submitted form tasks link to the submission; everything else re-opens its
      // own link. Mirrors how listOpenTasks resolves the authed fill route.
      link:
        n.formId && n.form?.published && n.form.publicToken
          ? `/forms/fill/${n.form.publicToken}`
          : n.link,
      canRsvp: n.kind === "MeetingInvite" && !!n.scheduledMeetingId && state === "Open",
    };
  });

  const last = page.at(-1);
  const nextCursor =
    hasMore && last
      ? { createdAt: last.createdAt.toISOString(), id: last.id }
      : null;

  return { items, nextCursor, counts: { open, cleared } };
}
