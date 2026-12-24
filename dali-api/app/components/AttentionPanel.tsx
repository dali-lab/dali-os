import { taskIdFromLink } from "~/lib/task-href";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useFetcher, useRevalidator } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  Eye,
  GraduationCap,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  CLASS_REMINDER_EVENT,
  ClassNotificationActions,
  hasClassActions,
} from "~/components/ClassNotificationActions";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Truncated } from "~/components/ui/Truncated";
import { Drawer } from "~/components/ui/Drawer";
import { IconButton } from "~/components/ui/IconButton";
import { Tooltip } from "~/components/ui/floating";
import { Tabs } from "~/components/ui/Tabs";
import { RsvpButtons, notifyTasksChanged } from "~/components/RsvpButtons";
import { buttonClasses } from "~/components/ui/Button";
import { LoadMore, type LoadMoreProps } from "~/components/ui/Pager";
import { cn } from "~/lib/cn";
import { projectWorkMeta, type ProjectWorkItem } from "~/lib/project-work";
import { EVENT_TYPES, isEventType, isProjectWorkEvent } from "~/lib/notification-events";
// The client mirror of ~/lib/tasks.server' `Task`, so the shell's panel pulls in no
// server code (see NotificationBell).
import type { OpenTask } from "~/components/NotificationBell";
import { ANSWER_TO_CLEAR_EVENTS } from "~/members/lib/coffee-chat";
import { DeclineReasonModal } from "~/members/components/CoffeeChatDecline";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

/* ------------------------------------------------------------------ */
/* The attention stack: open tasks, notifications (incl. meeting-invite */
/* RSVP) still waiting on the user and their assigned project tasks.     */
/* Rendered by the shell's bell                                         */
/* drawer and the My Tasks page, split into Project work and General    */
/* tabs.                                                                */
/*                                                                      */
/* The drawer is poll-driven, not loader-driven: the shell feeds it     */
/* from the same /api/notifications poll that backs the bell's count    */
/* (see NotificationBell), so acting on a card converges through        */
/* notifyTasksChanged() rather than a route revalidation.               */
/* ------------------------------------------------------------------ */

// One feed row, as /api/notifications returns it. Mirrors the fields the
// cards render — kept local so this client module imports no server code.
export type AttentionNotification = {
  id: string;
  kind: "General" | "MeetingInvite" | "MeetingReminder" | "SystemAnnouncement" | "Education";
  eventType?: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  scheduledMeetingId: string | null;
  memberClassId?: string | null;
  termId?: string | null;
  rsvp: "Accepted" | "Declined" | "Tentative" | null;
};

// How the panel opens a link. The shell passes its workspace opener so a task
// lands in a real tab; omitted, the link navigates.
export type OpenLink = (url: string, label: string) => void;

function openTarget(
  e: MouseEvent<HTMLAnchorElement>,
  link: string,
  label: string,
  onOpen?: OpenLink,
) {
  if (!onOpen) return;
  e.preventDefault();
  onOpen(link, label);
}

function formatDeadline(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function relativeTime(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

// Tasks are themselves notification rows (Task.id === Notification.id), so a
// task (e.g. an announcement-todo) also appears in the raw feed. Drop those
// duplicates — the task card is the richer rendering (deadline + form link) —
// so each item shows once.
//
// A read notification still belongs here only when it's a meeting invite: we
// keep those so the RSVP/status badge stays reachable. Every other read
// notification (e.g. an interview assignment already opened, so it's no longer
// a task) is finished business — its Dismiss can't change anything
// server-side, so the card would just sit here un-clearable. An answered
// invite is done too, and shows its verdict on the task list instead.
export function extraNotifications(
  tasks: { id: string }[],
  notifications: AttentionNotification[],
): AttentionNotification[] {
  const taskIds = new Set(tasks.map((t) => t.id));
  return notifications.filter((n) => {
    if (taskIds.has(n.id)) return false;
    if (n.readAt && n.kind !== "MeetingInvite") return false;
    if (n.scheduledMeetingId && n.rsvp) return false;
    return true;
  });
}

/** True when there is at least one card to show. */
export function hasAttentionContent(
  tasks: OpenTask[],
  notifications: AttentionNotification[],
): boolean {
  return tasks.length > 0 || extraNotifications(tasks, notifications).length > 0;
}

/** Server totals behind the first pages: General-tab tasks and project tasks. */
export type FeedTotals = { generalTasks?: number; projectTasks?: number };

/** Open tasks that land on the General tab. */
export function generalTaskCount(tasks: { eventType?: string | null }[]): number {
  return tasks.filter((t) => !isProjectWorkEvent(t.eventType)).length;
}

/**
 * Cards past the loaded pages, per tab. `tasks`, `notifications` and
 * `projectTasks` are every row loaded so far, cleared ones included, so
 * clearing a card doesn't also shrink the unloaded remainder. Task pings past
 * the first page aren't counted: most fold into a project card once loaded.
 */
export function unloadedCounts(
  tasks: { id: string; eventType?: string | null }[],
  notifications: AttentionNotification[],
  projectTasks: unknown[],
  totals: FeedTotals = {},
): Record<FeedTab, number> {
  const general =
    generalTaskCount(tasks) +
    extraNotifications(tasks, notifications).filter(
      (n) => !n.readAt && !isProjectWorkEvent(n.eventType),
    ).length;
  return {
    work: Math.max(0, (totals.projectTasks ?? projectTasks.length) - projectTasks.length),
    admin: Math.max(0, (totals.generalTasks ?? general) - general),
  };
}

/**
 * Per-tab counts: the tab's cards, less read invites kept only for their RSVP,
 * plus what that tab holds beyond the loaded pages. Pings folded into their
 * project task's card don't count twice.
 */
export function feedTabCounts(
  feed: Record<FeedTab, FeedCard[]>,
  unloaded: Partial<Record<FeedTab, number>> = {},
): Record<FeedTab, number> {
  const counted = (cards: FeedCard[]) =>
    cards.filter((c) => c.type !== "notification" || !c.notification.readAt).length;
  return {
    work: counted(feed.work) + (unloaded.work ?? 0),
    admin: counted(feed.admin) + (unloaded.admin ?? 0),
  };
}

/** Count of the loaded cards across both tabs (the drawer's "Showing N"). */
export function attentionCount(
  tasks: OpenTask[],
  notifications: AttentionNotification[],
  projectTasks: ProjectWorkItem[] = [],
): number {
  const counts = feedTabCounts(splitFeed(tasks, notifications, projectTasks));
  return counts.work + counts.admin;
}

/** The bell badge and titles: both tab counts, unloaded pages included. */
export function attentionTotal(
  tasks: OpenTask[],
  notifications: AttentionNotification[],
  projectTasks: ProjectWorkItem[],
  totals: FeedTotals = {},
): number {
  const counts = feedTabCounts(
    splitFeed(tasks, notifications, projectTasks),
    unloadedCounts(tasks, notifications, projectTasks, totals),
  );
  return counts.work + counts.admin;
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                 */
/* ------------------------------------------------------------------ */

export type FeedCard =
  | { type: "task"; task: OpenTask }
  | { type: "notification"; notification: AttentionNotification }
  // `pings`: unread Tasks-area notifications about this same task (due
  // reminder, assignment, comments), folded in rather than shown twice and
  // cleared when the card is acted on.
  | { type: "project"; item: ProjectWorkItem; pings: string[] };

export type FeedTab = "work" | "admin";

/** A card the viewer finished, so the page can drop it from pages it loaded. */
export type ClearedKind = "task" | "project" | "notification";
export type OnCleared = (id: string, kind: ClearedKind) => void;

export const FEED_TAB_LABELS: Record<FeedTab, string> = {
  work: "Project work",
  admin: "General",
};

// Which project task a ping is about: task.* events link to the board with
// `?side=task:<id>` (older ones `?task=<id>`).
function pingTaskId(link: string | null): string | null {
  return taskIdFromLink(link);
}

export function splitFeed(
  tasks: OpenTask[],
  notifications: AttentionNotification[],
  projectTasks: ProjectWorkItem[],
): Record<FeedTab, FeedCard[]> {
  const pingsByTask = new Map<string, string[]>(projectTasks.map((p) => [p.id, []]));
  const work: FeedCard[] = [];
  const admin: FeedCard[] = [];

  function place(
    card: FeedCard,
    id: string,
    eventType: string | null | undefined,
    link: string | null,
    unread: boolean,
  ) {
    if (!isProjectWorkEvent(eventType)) return admin.push(card);
    const folded = pingsByTask.get(pingTaskId(link) ?? "");
    if (folded && unread) return folded.push(id);
    work.push(card);
  }

  for (const task of tasks) {
    place({ type: "task", task }, task.id, task.eventType, task.link, true);
  }
  for (const notification of extraNotifications(tasks, notifications)) {
    place(
      { type: "notification", notification },
      notification.id,
      notification.eventType,
      notification.link,
      !notification.readAt,
    );
  }
  work.unshift(
    ...projectTasks.map((item): FeedCard => ({
      type: "project",
      item,
      pings: pingsByTask.get(item.id)!,
    })),
  );
  return { work, admin };
}

/** Both tabs as one list, for viewers who get a single feed (alumni). */
export function mergedFeed(feed: Record<FeedTab, FeedCard[]>): FeedCard[] {
  return [...feed.work, ...feed.admin];
}

export type FeedEntry =
  | { type: "card"; card: FeedCard }
  | { type: "stack"; key: string; eventType: string; label: string; cards: FeedCard[] };

function stackType(card: FeedCard): string | null {
  if (card.type === "task") return card.task.eventType ?? null;
  if (card.type === "notification") return card.notification.eventType ?? null;
  return null;
}

/** Cards of the same kind fold into one stack where the first of them sits, like a phone's notifications. */
export function stackFeed(cards: FeedCard[]): FeedEntry[] {
  const groups = new Map<string, FeedCard[]>();
  for (const card of cards) {
    const type = stackType(card);
    if (type) groups.set(type, [...(groups.get(type) ?? []), card]);
  }
  const placed = new Set<string>();
  const out: FeedEntry[] = [];
  for (const card of cards) {
    const type = stackType(card);
    const group = type ? groups.get(type)! : null;
    if (!type || !group || group.length < 2) {
      out.push({ type: "card", card });
      continue;
    }
    if (placed.has(type)) continue;
    placed.add(type);
    const label = isEventType(type) ? EVENT_TYPES[type].label : "Similar updates";
    out.push({ type: "stack", key: `s:${type}`, eventType: type, label, cards: group });
  }
  return out;
}

function cardKey(card: FeedCard): string {
  if (card.type === "task") return `t:${card.task.id}`;
  if (card.type === "notification") return `n:${card.notification.id}`;
  return `p:${card.item.id}`;
}

/* ------------------------------------------------------------------ */
/* The drawer (bell)                                                    */
/* ------------------------------------------------------------------ */

export function TasksDrawer({
  open,
  onClose,
  tasks,
  notifications,
  projectTasks,
  onOpen,
  seeAll,
  singleFeed = false,
  totals,
  allTasksLink = true,
  title = "Tasks",
}: {
  open: boolean;
  onClose: () => void;
  tasks: OpenTask[];
  notifications: AttentionNotification[];
  projectTasks: ProjectWorkItem[];
  onOpen?: OpenLink;
  seeAll?: ReactNode;
  singleFeed?: boolean;
  totals?: FeedTotals;
  // False where /notifications is not reachable (the partner portal).
  allTasksLink?: boolean;
  title?: string;
}) {
  const [tab, setTab] = useState<FeedTab>("work");
  const feed = splitFeed(tasks, notifications, projectTasks);
  const shown = attentionCount(tasks, notifications, projectTasks);
  const counts = feedTabCounts(feed, unloadedCounts(tasks, notifications, projectTasks, totals));
  const count = counts.work + counts.admin;

  return (
    <Drawer open={open} onClose={onClose} title={`${title} (${count})`} headerActions={seeAll} width={480}>
      {!singleFeed && (
        <div className="px-5 pb-3.5">
          <FeedTabs tab={tab} onChange={setTab} counts={counts} stretch />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-6">
        <TaskFeed
          cards={singleFeed ? mergedFeed(feed) : feed[tab]}
          tab={singleFeed ? undefined : tab}
          onOpen={onOpen}
          emptyText={singleFeed ? `New ${title.toLowerCase()} will show up here.` : undefined}
        />
        {count > shown && (
          <p className="text-center text-xs text-os-muted">
            Showing {shown.toLocaleString()} of {count.toLocaleString()}
            {allTasksLink && (
              <>
                {" "}
                <a
                  href="/notifications"
                  className="underline"
                  onClick={(e) => {
                    if (!onOpen) return;
                    e.preventDefault();
                    onOpen("/notifications", "My Tasks");
                  }}
                >
                  See all in My Tasks
                </a>
              </>
            )}
          </p>
        )}
      </div>
    </Drawer>
  );
}

export function FeedTabs({
  tab,
  onChange,
  counts,
  stretch,
}: {
  tab: FeedTab;
  onChange: (tab: FeedTab) => void;
  counts: Record<FeedTab, number>;
  stretch?: boolean;
}) {
  return (
    <Tabs
      size="sm"
      label="Task type"
      stretch={stretch}
      items={(["work", "admin"] as const).map((key) => ({
        label: FEED_TAB_LABELS[key],
        count: counts[key],
        active: tab === key,
        onClick: () => onChange(key),
      }))}
    />
  );
}

/** The cards for one tab, or its empty state. `grid` lays them two-up (page). */
export function TaskFeed({
  cards,
  tab,
  onOpen,
  grid = false,
  pager,
  onCleared,
  emptyText,
}: {
  cards: FeedCard[];
  tab?: FeedTab;
  onOpen?: OpenLink;
  grid?: boolean;
  pager?: LoadMoreProps;
  onCleared?: OnCleared;
  emptyText?: string;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  if (cards.length === 0 && !pager?.hasMore) {
    return (
      <EmptyState art="all-ticked" title="You're all caught up" className="m-auto py-10">
        {emptyText ??
          (tab === "work"
            ? "New project tasks will show up here."
            : tab === "admin"
              ? "Invites, mentions and requests will show up here."
              : "New tasks will show up here.")}
      </EmptyState>
    );
  }
  return (
    <>
      <div
        className={cn(
          grid ? "grid grid-cols-1 gap-3.5 lg:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3",
        )}
      >
        {stackFeed(cards).map((entry) =>
          entry.type === "card" ? (
            <FeedCardView key={cardKey(entry.card)} card={entry.card} onOpen={onOpen} filled={grid} onCleared={onCleared} />
          ) : (
            <FeedStack
              key={entry.key}
              stack={entry}
              open={expanded.has(entry.key)}
              onToggle={() => toggle(entry.key)}
              grid={grid}
              renderCard={(card) => (
                <FeedCardView key={cardKey(card)} card={card} onOpen={onOpen} filled={grid} onCleared={onCleared} />
              )}
            />
          ),
        )}
      </div>
      {pager && <LoadMore {...pager} />}
    </>
  );
}

function FeedStack({
  stack,
  open,
  onToggle,
  grid,
  renderCard,
}: {
  stack: Extract<FeedEntry, { type: "stack" }>;
  open: boolean;
  onToggle: () => void;
  grid: boolean;
  renderCard: (card: FeedCard) => ReactNode;
}) {
  const [front, ...rest] = stack.cards;
  if (open) {
    return (
      <section data-feed-stack={stack.eventType} data-open="1" className={cn("flex flex-col gap-3", grid && "col-span-full")}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {stack.label} · {stack.cards.length}
          </h3>
          <button
            type="button"
            aria-expanded
            onClick={onToggle}
            className="rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
          >
            Show less
          </button>
        </div>
        <div className={cn(grid ? "grid grid-cols-1 gap-3.5 lg:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3")}>
          {stack.cards.map((card) => (
            <div key={cardKey(card)} className="os-enter-rise">
              {renderCard(card)}
            </div>
          ))}
        </div>
      </section>
    );
  }
  const layer = "pointer-events-none absolute h-4 rounded-b-os-card border border-t-0 border-border bg-card";
  return (
    <section data-feed-stack={stack.eventType} data-open="0" className="relative flex flex-col">
      <div className="relative pb-3">
        <div className="relative z-10 rounded-os-card bg-card border border-border">{renderCard(front!)}</div>
        <span aria-hidden className={cn(layer, "inset-x-2.5 bottom-1.5 z-[5]")} />
        {rest.length > 1 && <span aria-hidden className={cn(layer, "inset-x-5 bottom-0 z-0 opacity-70")} />}
      </div>
      <button
        type="button"
        aria-expanded={false}
        aria-label={`Show ${rest.length} more: ${stack.label}`}
        onClick={onToggle}
        className="mt-1.5 self-center rounded-full px-2.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
      >
        {rest.length} more
      </button>
    </section>
  );
}

function FeedCardView({
  card,
  onOpen,
  filled,
  onCleared,
}: {
  card: FeedCard;
  onOpen?: OpenLink;
  filled: boolean;
  onCleared?: OnCleared;
}) {
  if (card.type === "task") {
    return <TaskCard task={card.task} onOpen={onOpen} filled={filled} onCleared={onCleared} />;
  }
  if (card.type === "notification") {
    return (
      <NotificationCard notification={card.notification} onOpen={onOpen} filled={filled} onCleared={onCleared} />
    );
  }
  return (
    <ProjectTaskCard item={card.item} pings={card.pings} onOpen={onOpen} filled={filled} onCleared={onCleared} />
  );
}

/* ------------------------------------------------------------------ */
/* Card pieces                                                          */
/* ------------------------------------------------------------------ */

// Every card is the same shape: up to three single-line rows of text in a
// fixed-height block (leading-5 / 6 / 5 plus two gaps = 76px), then the
// actions. So the buttons sit at the same place on every card, and `h-full` +
// `mt-auto` keeps them bottom-aligned across a grid row. Drawer cards are
// outlined on the drawer's card fill; page cards take the fill themselves.
// Secondary actions (dismiss, mark done, a bare open link) ride in the
// top-right `corner` as icon-only buttons; the bottom row keeps only the
// card's primary choice.
export function CardShell({
  filled,
  project,
  title,
  body,
  meta,
  corner,
  children,
}: {
  filled: boolean;
  project?: string;
  title: string;
  body?: string | null;
  meta: ReactNode;
  /** Icon-only secondary actions, pinned to the card's top-right corner. */
  corner?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article
      className={cn(
        "relative flex h-full min-w-0 flex-col rounded-os-card border border-border px-[14px] py-[12px]",
        filled && "bg-card",
      )}
    >
      {corner != null && (
        <div className="absolute right-2.5 top-2.5 flex items-center gap-0.5">{corner}</div>
      )}
      <div className={cn("flex min-h-[4.75rem] flex-col gap-1.5", corner != null && "pr-8")}>
        {project && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-5 text-os-muted">
            <i className="h-[7px] w-[7px] shrink-0 rounded-full bg-os-accent" aria-hidden />
            <Truncated text={project} />
          </span>
        )}
        <Truncated
          as="h3"
          text={title}
          className="text-base font-semibold leading-6 text-foreground"
        />
        {body && (
          <Truncated as="p" text={body} className="text-sm leading-5 text-muted-foreground" />
        )}
        {meta}
      </div>
      {children && <div className="mt-auto flex flex-wrap gap-2 pt-3.5">{children}</div>}
    </article>
  );
}

export function Meta({
  icon: Icon,
  lead,
  warn = false,
  text,
}: {
  icon?: LucideIcon;
  /** Drawn before the text in place of an icon (a status dot). */
  lead?: ReactNode;
  warn?: boolean;
  text: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-[7px] text-sm leading-5",
        warn ? "text-os-amber" : "text-muted-foreground",
      )}
    >
      {Icon && <Icon strokeWidth={1.5} className="h-[15px] w-[15px] shrink-0" aria-hidden />}
      {lead}
      <Truncated text={text} />
    </div>
  );
}

export const ctaClass = (primary: boolean) =>
  buttonClasses(primary ? "primary" : "secondary", "sm");
export const ctaIcon = "h-[15px] w-[15px] [stroke-width:1.5]";

export function CtaLink({
  href,
  label,
  onOpen,
  icon: Icon,
  primary = false,
  children,
  onBeforeOpen,
}: {
  href: string;
  label: string;
  onOpen?: OpenLink;
  icon: LucideIcon;
  primary?: boolean;
  children: ReactNode;
  onBeforeOpen?: () => void;
}) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onBeforeOpen?.();
        openTarget(e, href, label, onOpen);
      }}
      className={ctaClass(primary)}
    >
      <Icon className={ctaIcon} aria-hidden />
      {children}
    </a>
  );
}

/** Icon-only corner link (the anchor twin of `IconButton`). */
function CornerLink({
  href,
  label,
  onOpen,
  onBeforeOpen,
}: {
  href: string;
  label: string;
  onOpen?: OpenLink;
  onBeforeOpen?: () => void;
}) {
  return (
    <Tooltip content={label} placement="bottom">
      <a
        href={href}
        aria-label={label}
        onClick={(e) => {
          onBeforeOpen?.();
          openTarget(e, href, label, onOpen);
        }}
        className="inline-flex items-center justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
      >
        <ExternalLink strokeWidth={1.5} className="h-4 w-4" aria-hidden />
      </a>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ */
/* Task card. Three shapes, by how the task clears:                     */
/*   - meeting invite  → RSVP buttons (Accept/Maybe/Decline)             */
/*   - has an attached form (hasAction + link) → link to the form; the   */
/*     submit marks it read, so no Confirm                               */
/*   - everything else → its link (if any) plus a Confirm button that    */
/*     marks the notification read. A bare link doesn't self-clear, so   */
/*     Confirm is how the user says "handled".                           */
/* ------------------------------------------------------------------ */

function TaskCard({
  task: t,
  onOpen,
  filled,
  onCleared,
}: {
  task: OpenTask;
  onOpen?: OpenLink;
  filled: boolean;
  onCleared?: OnCleared;
}) {
  const revalidator = useRevalidator();
  const { confirm: confirmDialog } = useDialog();
  const [confirming, setConfirming] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const meta = t.dueAt ? (
    <Meta icon={CalendarClock} text={formatDeadline(t.dueAt)} />
  ) : (
    <Meta text={t.source === "meeting" ? "Awaiting your response" : "Action needed"} />
  );
  const shell = (children?: ReactNode, corner?: ReactNode) => (
    <CardShell filled={filled} title={t.title} body={t.body} meta={meta} corner={corner}>
      {children}
    </CardShell>
  );

  // Meeting invites clear only on RSVP, never on a click — Accept/Maybe/Decline
  // inline. The RSVP revalidates, dropping the answered invite.
  if (t.source === "meeting") {
    return shell(<RsvpButtons notificationId={t.id} onSaved={() => onCleared?.(t.id, "task")} size="sm" className="gap-2" />);
  }

  // A form todo self-clears on submit, so the card links to the form. But a
  // recipient who won't (or can't) fill it would otherwise be stuck with it
  // forever — the /read endpoint refuses a plain read — so offer a confirmed
  // Dismiss that clears the reminder without submitting (intent=dismiss).
  async function dismissForm() {
    const ok = await confirmDialog({
      title: "Dismiss this reminder?",
      description:
        "You haven't submitted this form. Dismissing removes it from your tasks. You can still find it in History.",
      confirmLabel: "Dismiss",
    });
    if (!ok) return;
    setDismissing(true);
    try {
      await fetch(`/api/notifications/${t.id}/read`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ intent: "dismiss" }),
      });
      onCleared?.(t.id, "task");
      revalidator.revalidate();
      notifyTasksChanged();
    } catch {
      setDismissing(false);
    }
  }

  if (t.formTodo && t.link) {
    return shell(
      <CtaLink href={t.link} label={t.title} onOpen={onOpen} icon={ArrowRight} primary>
        Open form
      </CtaLink>,
      <IconButton label="Dismiss" icon={X} onClick={dismissForm} disabled={dismissing} />,
    );
  }

  // Other self-clearing tasks that merely link (onboarding, an apply-to-cycle
  // task): opening is the action, there's no Confirm.
  if (t.hasAction && t.link) {
    return shell(
      <CtaLink href={t.link} label={t.title} onOpen={onOpen} icon={ArrowRight} primary>
        Open
      </CtaLink>,
    );
  }

  // Everything else: a Confirm button marks the task read. If it also carries
  // a link, expose it as a separate "Open" affordance so navigating and
  // confirming stay distinct actions.
  async function confirm() {
    setConfirming(true);
    try {
      await fetch(`/api/notifications/${t.id}/read`, {
        method: "POST",
        credentials: "include",
      });
      onCleared?.(t.id, "task");
      revalidator.revalidate();
      notifyTasksChanged();
    } catch {
      setConfirming(false);
    }
  }

  return shell(
    <button type="button" onClick={confirm} disabled={confirming} className={ctaClass(true)}>
      <Check className={ctaIcon} aria-hidden />
      {confirming ? "Confirming…" : "Confirm"}
    </button>,
    t.link ? <CornerLink href={t.link} label="Open" onOpen={onOpen} /> : undefined,
  );
}

/* ------------------------------------------------------------------ */
/* Notification card                                                    */
/* ------------------------------------------------------------------ */

function NotificationCard({
  notification,
  onOpen,
  filled,
  onCleared,
}: {
  notification: AttentionNotification;
  onOpen?: OpenLink;
  filled: boolean;
  onCleared?: OnCleared;
}) {
  const revalidator = useRevalidator();
  const isInvite =
    notification.kind === "MeetingInvite" && !!notification.scheduledMeetingId;
  const [rsvp, setRsvp] = useState<AttentionNotification["rsvp"]>(notification.rsvp);
  const [dismissing, setDismissing] = useState(false);

  // Invites clear by RSVP, never by dismiss (the /read endpoint exempts them),
  // so the Dismiss control is offered for every other notification. It marks
  // the row read, dropping the card from the panel.
  async function dismiss() {
    setDismissing(true);
    try {
      await fetch(`/api/notifications/${notification.id}/read`, {
        method: "POST",
        credentials: "include",
      });
      onCleared?.(notification.id, "notification");
      revalidator.revalidate();
      notifyTasksChanged();
    } catch {
      setDismissing(false);
    }
  }

  const meta = (
    <Meta
      icon={isInvite ? Calendar : Clock}
      text={rsvp ?? relativeTime(notification.createdAt)}
    />
  );

  const isCoffeeChatAnswer =
    !!notification.eventType &&
    ANSWER_TO_CLEAR_EVENTS.includes(notification.eventType) &&
    !!notification.link;
  const awaitingRsvp = isInvite && !rsvp;
  // Dismiss rides the corner when the card keeps a primary Open; without a
  // link it stays the card's one visible (text) action.
  const cornerDismiss =
    !isInvite && !isCoffeeChatAnswer && !!notification.link ? (
      <IconButton label="Dismiss" icon={Check} onClick={dismiss} disabled={dismissing} />
    ) : undefined;

  return (
    <CardShell
      filled={filled}
      title={notification.title}
      body={notification.body}
      meta={meta}
      corner={cornerDismiss}
    >
      {awaitingRsvp ? (
        <RsvpButtons
          notificationId={notification.id}
          onResponded={setRsvp}
          onFailed={() => setRsvp(notification.rsvp)}
          size="sm"
          className="gap-2"
        />
      ) : isCoffeeChatAnswer ? (
        <CoffeeChatAnswer action={notification.link!} />
      ) : hasClassActions(notification) ? (
        <>
          {notification.eventType === CLASS_REMINDER_EVENT && notification.link && (
            <CtaLink
              href={notification.link}
              label="Calendar settings"
              onOpen={onOpen}
              icon={GraduationCap}
              primary
            >
              Add classes
            </CtaLink>
          )}
          <ClassNotificationActions
            notification={notification}
            onDone={() => onCleared?.(notification.id, "notification")}
          />
        </>
      ) : (
        <>
          {notification.link && (
            <CtaLink
              href={notification.link}
              label={notification.title}
              onOpen={onOpen}
              icon={ExternalLink}
              primary
              // keepalive so the POST survives the navigation the anchor may
              // start. Meeting invites clear only via RSVP, never via link.
              onBeforeOpen={() => {
                if (notification.readAt || isInvite) return;
                fetch(`/api/notifications/${notification.id}/read`, {
                  method: "POST",
                  credentials: "include",
                  keepalive: true,
                });
              }}
            >
              Open
            </CtaLink>
          )}
          {!isInvite && !notification.link && (
            <button
              type="button"
              onClick={dismiss}
              disabled={dismissing}
              className={ctaClass(true)}
            >
              <Check className={ctaIcon} aria-hidden />
              {dismissing ? "Dismissing…" : "Dismiss"}
            </button>
          )}
        </>
      )}
    </CardShell>
  );
}

// Accept / Decline for a coffee chat or resume review request, posted to the
// request's own page action. Decline asks for an optional reason first.
function CoffeeChatAnswer({ action }: { action: string }) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const [declining, setDeclining] = useState(false);
  const busy = fetcher.state !== "idle";
  const sent = useRef(false);
  // The shell's task list refreshes on this event, not on a route revalidation,
  // so fire it once the answer has actually landed.
  useEffect(() => {
    if (busy) sent.current = true;
    else if (sent.current) {
      sent.current = false;
      notifyTasksChanged();
    }
  }, [busy]);
  const answer = (value: "accept" | "decline", reason?: string) =>
    fetcher.submit(reason ? { answer: value, reason } : { answer: value }, { method: "post", action });
  return (
    <>
      <button type="button" onClick={() => answer("accept")} disabled={busy} className={ctaClass(true)}>
        <Check className={ctaIcon} aria-hidden />
        Accept
      </button>
      <button type="button" onClick={() => setDeclining(true)} disabled={busy} className={ctaClass(false)}>
        <X className={ctaIcon} aria-hidden />
        Decline
      </button>
      {!declining && fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}
      <DeclineReasonModal
        open={declining}
        firstName={null}
        busy={busy}
        error={fetcher.data?.error}
        onClose={() => setDeclining(false)}
        onDecline={(reason) => {
          answer("decline", reason);
          setDeclining(false);
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Project task card (Project work tab)                                 */
/* ------------------------------------------------------------------ */

const WORK_META_ICON = {
  overdue: AlertTriangle,
  stale: AlertTriangle,
  review: Eye,
  due: Clock,
  none: Calendar,
} as const;

function ProjectTaskCard({
  item,
  pings,
  onOpen,
  filled,
  onCleared,
}: {
  item: ProjectWorkItem;
  pings: string[];
  onOpen?: OpenLink;
  filled: boolean;
  onCleared?: OnCleared;
}) {
  const revalidator = useRevalidator();
  const toast = useToast();
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const meta = projectWorkMeta(item);

  // The folded pings were only pointing at this task, so acting on it clears
  // them. keepalive: Open task may navigate away mid-request.
  function clearPings() {
    return Promise.all(
      pings.map((id) =>
        fetch(`/api/notifications/${id}/read`, {
          method: "POST",
          credentials: "include",
          keepalive: true,
        }).catch(() => undefined),
      ),
    );
  }

  // Same endpoint as a drag into the Done column, so assignee notifications and
  // the GitHub mirror follow. Hidden at once; the poll converges the count.
  async function markDone() {
    setState("saving");
    try {
      const res = await fetch(`/api/tasks/${item.id}/move`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "Done", position: 0 }),
      });
      if (!res.ok) throw new Error();
      // Before the refresh: with the task gone, an uncleared ping would
      // surface as its own card.
      await clearPings();
      setState("done");
      onCleared?.(item.id, "project");
      toast.success("Marked done");
      revalidator.revalidate();
      notifyTasksChanged();
    } catch {
      setState("idle");
      toast.error("Couldn't mark this task done.");
    }
  }

  if (state === "done") return null;

  return (
    <CardShell
      filled={filled}
      project={item.projectName}
      title={item.title}
      meta={
        <Meta icon={WORK_META_ICON[meta.kind]} warn={meta.warn} text={meta.text} />
      }
      corner={
        <IconButton
          label="Mark done"
          icon={Check}
          onClick={markDone}
          disabled={state === "saving"}
        />
      }
    >
      <CtaLink
        href={item.link}
        label={item.title}
        onOpen={onOpen}
        icon={ArrowRight}
        primary
        onBeforeOpen={() => {
          if (pings.length) void clearPings().then(notifyTasksChanged);
        }}
      >
        Open task
      </CtaLink>
    </CardShell>
  );
}
