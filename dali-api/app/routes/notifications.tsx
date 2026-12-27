import { formatDateTime } from "~/lib/display";
import { useTabHref } from "~/hooks/useTabHref";
import { tabCrumb } from "~/lib/page-trails";
import { SkeletonRows } from "~/components/ui/Skeleton";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { PageTitle } from "~/components/PageTitle";
import { ListChecks } from "lucide-react";
import { FilterBar, choiceFilter } from "~/components/FilterBar";
import { Pill, StatusTag } from "~/components/ui/Pill";
import type { StatusWord } from "~/lib/status-meaning";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLoaderData, useRevalidator, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
import { useSearchParamChoice, useSearchParamState } from "~/hooks/useSearchParamState";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { Briefcase, ExternalLink, History, Inbox, RotateCcw } from "lucide-react";
import { ProjectWorkList, type ProjectWorkRow } from "~/components/ProjectWorkList";
import { SectionHeading } from "~/components/SectionHeading";
import { LoadMore, type LoadMoreProps } from "~/components/ui/Pager";
import { fetchCursorPage, useLoadMore } from "~/hooks/useLoadMore";
import { PageTabRow } from "~/components/os-page";
import { getUserRoles } from "~/lib/roles";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import {
  listOpenTasksPage,
  listMyProjectTasksPage,
  openTasksTotal,
  generalTasksTotal,
  projectTasksTotal,
  listNotificationHistory,
  type Task,
  type NotificationHistoryItem,
  type NotificationHistoryResult,
  type NotificationState,
} from "~/lib/tasks.server";
import { listMyNotifications } from "~/lib/notifications.server";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { getZonedYMD, zonedDayLabel } from "~/lib/timezone";
import { RsvpButtons } from "~/components/RsvpButtons";
import {
  CardShell,
  CtaLink,
  FEED_TAB_LABELS,
  Meta,
  TaskFeed,
  ctaClass,
  ctaIcon,
  feedTabCounts,
  mergedFeed,
  splitFeed,
  unloadedCounts,
  type AttentionNotification,
  type ClearedKind,
  type FeedCard,
  type FeedTab,
  type OnCleared,
} from "~/components/AttentionPanel";
import type { ProjectWorkItem } from "~/lib/project-work";
import type { Route } from "./+types/notifications";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export const meta: Route.MetaFunction = () => [
  { title: "My tasks · DALI OS" },
];

export const handle = {
  breadcrumbTrail: (data: unknown, params: URLSearchParams) => [
    { label: "My tasks", to: "/notifications" },
    ...((data as { singleFeed?: boolean }).singleFeed ? [] : [tabCrumb(params, "tab", PAGE_TAB_LABELS, "work")]),
  ],
};

// Tab is driven by ?tab=work|open|history. `open` is the General feed; `work`
// is the default. The History tab
// fetches incrementally from /api/notifications with the additive history
// params. The open tabs render the same cards as the bell's drawer.
type PageTab = "work" | "open" | "history";
const PAGE_TAB_LABELS = { work: FEED_TAB_LABELS.work, open: FEED_TAB_LABELS.admin, history: "History" };
const PAGE_TAB_ICONS = { work: Briefcase, open: Inbox, history: History } as const;

// History's status and search fetch their own pages; only the tab reloads.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["tab"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { auth } = await requireLabViewer(request);

  const userId = auth.user.sub;
  const url = new URL(request.url);

  const [taskPage, { items }, projectPage, roles] = await Promise.all([
    listOpenTasksPage(userId),
    listMyNotifications(userId),
    listMyProjectTasksPage(userId),
    getUserRoles(userId, request),
  ]);
  const [taskTotal, generalTaskTotal, projectTotal] = await Promise.all([
    openTasksTotal(userId, taskPage),
    generalTasksTotal(userId, taskPage),
    projectTasksTotal(userId, projectPage),
  ]);
  const notifications: AttentionNotification[] = items.map((n) => ({
    id: n.id,
    kind: n.kind,
    eventType: n.eventType,
    title: n.title,
    body: n.body,
    link: n.link,
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
    scheduledMeetingId: n.scheduledMeetingId,
    rsvp: n.rsvp,
  }));

  let history: NotificationHistoryResult | null = null;
  if (url.searchParams.get("tab") === "history") {
    const status = url.searchParams.get("status");
    history = await listNotificationHistory(userId, {
      status: status === "open" || status === "cleared" ? status : "all",
    });
  }

  return {
    tasks: taskPage.items,
    tasksCursor: taskPage.nextCursor,
    taskTotal,
    generalTaskTotal,
    notifications,
    projectTasks: projectPage.items,
    projectCursor: projectPage.nextCursor,
    projectTotal,
    history,
    singleFeed: roles.hasAlumniView,
  };
}

const STATE_WORD: Record<NotificationState, StatusWord | "Cleared"> = {
  Open: "To do",
  Submitted: "Done",
  Cleared: "Cleared",
  Cancelled: "Cancelled",
  Expired: "Expired",
};

function StateTag({ state }: { state: NotificationState }) {
  const word = STATE_WORD[state];
  return word === "Cleared" ? <Pill dot="unset">Cleared</Pill> : <StatusTag word={word} />;
}

// Group history rows into Today / Yesterday / <date> buckets, preserving the
// newest-first order the server returns. The day boundary is computed in the
// viewer's timezone so an 11pm-ET item doesn't read "Yesterday" to a PT user.
function dayLabel(iso: string, tz: string): string {
  const now = new Date();
  const sameYear = getZonedYMD(new Date(iso), tz).year === getZonedYMD(now, tz).year;
  return zonedDayLabel(iso, now, tz, {
    month: "long",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
}

const HISTORY_STATUSES = ["all", "open", "cleared"] as const;

export function HistoryTab({
  initial,
  initialStatus,
}: {
  initial: NotificationHistoryResult;
  initialStatus: "open" | "cleared" | "all";
}) {
  const [status, setStatus] = useSearchParamChoice("status", HISTORY_STATUSES, "all");
  const [q, setQ] = useSearchParamState("q", { debounceMs: 300 });
  const [debouncedQ, setDebouncedQ] = useState(() => q.trim());
  const [items, setItems] = useState<NotificationHistoryItem[]>(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [counts, setCounts] = useState(initial.counts);
  const [loading, setLoading] = useState(false);
  const filtersOn = status !== "all" || debouncedQ !== "";
  const tz = useUserTimeZone();

  // Debounce the search box so typing doesn't fire a request per keystroke.
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => window.clearTimeout(id);
  }, [q]);

  // (Re)load the first page whenever a filter changes. The loader already
  // sent the page for the starting filters, so the first run has nothing to fetch.
  const shownFilters = useRef(`${initialStatus}|`);
  useEffect(() => {
    const filters = `${status}|${debouncedQ}`;
    if (shownFilters.current === filters) return;
    shownFilters.current = filters;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ status });
    if (debouncedQ) params.set("q", debouncedQ);
    fetch(`/api/notifications?${params.toString()}`, {
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: NotificationHistoryResult | null) => {
        if (cancelled || !data) return;
        setItems(data.items);
        setCursor(data.nextCursor);
        setCounts(data.counts);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status, debouncedQ]);

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);
    const params = new URLSearchParams({
      status,
      cursor: JSON.stringify(cursor),
    });
    if (debouncedQ) params.set("q", debouncedQ);
    try {
      const r = await fetch(`/api/notifications?${params.toString()}`, {
        credentials: "include",
      });
      if (!r.ok) return;
      const data = (await r.json()) as NotificationHistoryResult;
      setItems((prev) => [...prev, ...data.items]);
      setCursor(data.nextCursor);
    } finally {
      setLoading(false);
    }
  }

  async function markUnread(id: string) {
    const r = await fetch(`/api/notifications/${id}/read`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intent: "unread" }),
    });
    if (!r.ok) return;
    // Self-clearing rows (meeting invites, form todos, onboarding) own their
    // read state — the endpoint reports `skipped` instead of re-opening them,
    // so don't paint a flip the server didn't make.
    const body = (await r.json().catch(() => null)) as { skipped?: string } | null;
    if (body?.skipped) return;
    // Reflect the flip locally: move the row's state to Open and bump counts.
    setItems((prev) =>
      prev
        .map((n) =>
          n.id === id ? { ...n, state: "Open" as const, clearedAt: null } : n,
        )
        // If we're viewing only cleared rows, a re-opened row no longer belongs.
        .filter((n) => (status === "cleared" ? n.id !== id : true)),
    );
    setCounts((c) => ({ open: c.open + 1, cleared: Math.max(0, c.cleared - 1) }));
  }

  // Group rows by calendar day, keeping server order.
  const groups = useMemo(() => {
    const out: { label: string; rows: NotificationHistoryItem[] }[] = [];
    for (const item of items) {
      const label = dayLabel(item.sentAt, tz);
      const last = out[out.length - 1];
      if (last && last.label === label) last.rows.push(item);
      else out.push({ label, rows: [item] });
    }
    return out;
  }, [items, tz]);

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        search={{ value: q, onChange: setQ, placeholder: "Search notifications" }}
        columns={[
          choiceFilter({
            key: "status",
            label: "Status",
            icon: ListChecks,
            value: status === "all" ? null : status,
            options: [
              { value: "open", label: "Open", count: counts.open },
              { value: "cleared", label: "Cleared", count: counts.cleared },
            ],
            onChange: (next) => setStatus(next ?? "all"),
          }),
        ]}
      />

      {items.length === 0 ? (
        loading ? (
          <SkeletonRows rows={5} label="Loading notifications" />
        ) : filtersOn ? (
          <NoResults title="No notifications match" onClear={() => {
              setQ("");
              setStatus("all");
            }} />
        ) : (
          <EmptyState art="bell-check" title="No notifications">
            New notifications will show up here.
          </EmptyState>
        )
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) => (
            <div key={g.label} className="flex flex-col gap-2">
              <h2 className="text-base font-semibold text-foreground">
                {g.label}
              </h2>
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 xl:grid-cols-3">
                {g.rows.map((n) => (
                  <CardShell
                    key={n.id}
                    filled
                    title={n.title}
                    body={n.body}
                    meta={
                      <Meta
                        lead={<StateTag state={n.state} />}
                        text={[
                          n.sender,
                          `sent ${formatDateTime(n.sentAt, tz)}`,
                          n.clearedAt && `cleared ${formatDateTime(n.clearedAt, tz)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      />
                    }
                  >
                    {n.canRsvp ? (
                      <RsvpButtons notificationId={n.id} size="md" className="gap-2" />
                    ) : n.link || n.clearedAt ? (
                      <>
                        {/* Invites carry RSVP instead: their link only dumps
                            you on the calendar. */}
                        {n.link && (
                          <CtaLink
                            href={n.link}
                            label={n.title}
                            icon={ExternalLink}
                          >
                            {n.state === "Submitted" ? "View" : "Open"}
                          </CtaLink>
                        )}
                        {n.clearedAt && (
                          <button
                            type="button"
                            onClick={() => void markUnread(n.id)}
                            className={ctaClass}
                          >
                            <RotateCcw className={ctaIcon} aria-hidden />
                            Mark unread
                          </button>
                        )}
                      </>
                    ) : null}
                  </CardShell>
                ))}
              </div>
            </div>
          ))}
          <LoadMore hasMore={!!cursor} onLoadMore={loadMore} loading={loading} />
        </div>
      )}
    </div>
  );
}

/** The tasks by due date, then anything else about project work that isn't one of them. */
function ProjectWorkTab({
  cards,
  finished,
  pager,
  onDone,
  onReopened,
  onCleared,
}: {
  cards: FeedCard[];
  finished: ProjectWorkItem[];
  pager: LoadMoreProps;
  onDone: (item: ProjectWorkItem, pings: string[]) => void;
  onReopened: (item: ProjectWorkItem) => void;
  onCleared: OnCleared;
}) {
  const open = cards.flatMap((c) => (c.type === "project" ? [{ item: c.item, pings: c.pings, done: false }] : []));
  const updates = cards.filter((c) => c.type !== "project");
  const rows: ProjectWorkRow[] = [...open, ...finished.map((item) => ({ item, pings: [], done: true }))].sort(
    (a, b) => (a.item.dueAt ?? "~").localeCompare(b.item.dueAt ?? "~"),
  );
  if (rows.length === 0) return <TaskFeed grid cards={updates} tab="work" pager={pager} onCleared={onCleared} />;
  return (
    <>
      <ProjectWorkList rows={rows} onDone={onDone} onReopened={onReopened} />
      <LoadMore {...pager} />
      {updates.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionHeading title="Updates" count={updates.length} />
          <TaskFeed grid cards={updates} onCleared={onCleared} />
        </section>
      )}
    </>
  );
}

export default function NotificationsRoute() {
  const data = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();

  const raw = searchParams.get("tab");
  const tab: PageTab =
    raw === "history"
      ? "history"
      : raw === "open"
        ? "open"
        : "work";

  const { tabHref } = useTabHref("tab", ["status", "q"]);

  const revalidator = useRevalidator();
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());
  // Clears the loader's totals do not reflect yet; reset once it revalidates.
  const [pending, setPending] = useState({ task: 0, project: 0 });
  useEffect(() => setPending({ task: 0, project: 0 }), [data]);
  const onCleared = useCallback((id: string, kind: ClearedKind) => {
    setCleared((prev) => new Set(prev).add(id));
    if (kind !== "notification") setPending((prev) => ({ ...prev, [kind]: prev[kind] + 1 }));
  }, []);

  const loadedProjects = useRef(0);
  const openMore = useLoadMore<Task>({
    items: data.tasks,
    nextCursor: data.tasksCursor,
    fetchPage: (cursor) => fetchCursorPage(`/api/my-tasks?kind=open&cursor=${encodeURIComponent(cursor)}`),
    idOf: (t) => t.id,
  });
  // The offset is the number of project tasks still loaded rather than the
  // server's cursor, so finishing a task does not skip the row behind it.
  const projectMore = useLoadMore<ProjectWorkItem>({
    items: data.projectTasks,
    nextCursor: data.projectCursor,
    fetchPage: () => fetchCursorPage(`/api/my-tasks?kind=project&cursor=${loadedProjects.current}`),
    idOf: (t) => t.id,
  });

  const tasks: Task[] = openMore.items.filter((t) => !cleared.has(t.id));
  const projectTasks = projectMore.items.filter((t) => !cleared.has(t.id));
  const [finished, setFinished] = useState<ProjectWorkItem[]>([]);
  const onTaskDone = (item: ProjectWorkItem, pings: string[]) => {
    setFinished((prev) => [...prev, item]);
    onCleared(item.id, "project");
    for (const id of pings) onCleared(id, openMore.items.some((t) => t.id === id) ? "task" : "notification");
  };
  const onTaskReopened = (item: ProjectWorkItem) => {
    setFinished((prev) => prev.filter((t) => t.id !== item.id));
    setCleared((prev) => new Set([...prev].filter((id) => id !== item.id)));
    setPending((prev) => ({ ...prev, project: prev.project - 1 }));
    revalidator.revalidate();
  };
  loadedProjects.current = projectTasks.length;
  const notifications = data.notifications.filter((n) => !cleared.has(n.id));

  const taskTotal = Math.max(0, data.taskTotal - pending.task);
  const projectTotal = Math.max(0, data.projectTotal - pending.project);
  const openPager = { ...openMore.pager, shown: tasks.length, total: taskTotal };
  const projectPager = { ...projectMore.pager, shown: projectTasks.length, total: projectTotal };

  const feed = splitFeed(tasks, notifications, projectTasks);
  const counts = feedTabCounts(
    feed,
    unloadedCounts(openMore.items, data.notifications, projectMore.items, {
      generalTasks: data.generalTaskTotal,
      projectTasks: data.projectTotal,
    }),
  );
  const count = counts.work + counts.admin;
  const feedTab: FeedTab = tab === "work" ? "work" : "admin";

  const initialStatus =
    (searchParams.get("status") as "open" | "cleared" | "all") || "all";

  const tabs: { key: PageTab; label: string; count?: number }[] = [
    { key: "work", label: PAGE_TAB_LABELS.work, count: counts.work },
    { key: "open", label: PAGE_TAB_LABELS.open, count: counts.admin },
    { key: "history", label: PAGE_TAB_LABELS.history },
  ];

  return (
    <div className="w-full flex flex-col gap-6">
      <PageTitle hidden>My tasks ({count})</PageTitle>
      {!data.singleFeed && (
        <PageTabRow
          label="Task type"
          tabs={tabs.map((t) => ({
            label: t.label,
            count: t.count,
            icon: PAGE_TAB_ICONS[t.key],
            active: tab === t.key,
            href: tabHref(t.key),
          }))}
        />
      )}

      {data.singleFeed ? (
        <>
          <TaskFeed grid cards={mergedFeed(feed)} pager={openPager} onCleared={onCleared} />
          <LoadMore {...projectPager} />
        </>
      ) : tab === "history" && data.history ? (
        <HistoryTab initial={data.history} initialStatus={initialStatus} />
      ) : feedTab === "work" ? (
        <ProjectWorkTab
          cards={feed.work}
          finished={finished}
          pager={projectPager}
          onDone={onTaskDone}
          onReopened={onTaskReopened}
          onCleared={onCleared}
        />
      ) : (
        <TaskFeed grid cards={feed.admin} tab="admin" pager={openPager} onCleared={onCleared} />
      )}
    </div>
  );
}
