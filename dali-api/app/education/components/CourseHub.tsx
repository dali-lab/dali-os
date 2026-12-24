import { Link, useFetcher, useSearchParams } from "react-router";
import { useEffect, useId, useMemo, useState } from "react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Pill, type PillTone } from "~/components/ui/Pill";
import { PageTabRow } from "~/components/os-page";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { formatDateTime, formatSessionWhen } from "~/lib/display";
import {
  OfferingDiscussion,
  type DiscussionPost as OfferingDiscussionPost,
} from "./OfferingDiscussion";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { isSessionPast, isSessionUpcoming } from "~/education/lib/session-time";
import { DocEditor } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { Avatar } from "~/components/ui/Avatar";
import { CalendarDays, Check, ChevronLeft, ChevronRight, FileText, GraduationCap, LayoutGrid, MessagesSquare, Paperclip, PlayCircle, Users } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { Segmented } from "~/components/ui/Segmented";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { toDatetimeLocal } from "~/education/components/OfferingFields";
import { SessionCalendar, type CalendarSession } from "~/education/components/manage/SessionCalendar";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { portalJourneyPath, withJourneyBase } from "~/journeys/lib/paths";
import {
  addDays,
  formatDayLabel,
  formatMonthLabel,
  formatWeekLabel,
  initialFocusDay,
  monthOf,
  shiftMonth,
  splitLocal,
  ymd,
  type CalendarView,
} from "~/education/components/manage/session-calendar";
import { TextArea } from "~/components/ui/TextArea";

// The enrolled course hub, shared by the member surface and the portal
// mirror. `basePath` decides where page/assignment links land
// (/education/:id vs /portal/education/:id); posting to discussions goes to
// the surrounding route's action.

export type HubData = {
  journey: {
    id: string;
    href: string;
    title: string;
    done: number;
    total: number;
    started: boolean;
    modules?: { id: string; title: string; href: string; done: boolean }[];
  } | null;
  offering: { id: string; title: string; descriptionHtml: string };
  instructors: { id: string; name: string; photoUrl: string | null }[];
  classmates: { id: string; name: string; photoUrl: string | null; isMe: boolean }[];
  announcements: OfferingDiscussionPost[];
  myAttendance?: { attended: number; held: number; total: number };
  sessions: {
    id: string;
    sequence: number;
    title: string | null;
    datetime: string | Date;
    endsAt: string | Date;
    location: string | null;
    notes: string | null;
    recordingUrl: string | null;
    checkInOpen: boolean;
    myAttendance: "Present" | "Absent" | "Excused" | null;
    journeyModuleIds?: string[];
  }[];
  materials: {
    id: string;
    title: string;
    isFolder: boolean;
    sessionId: string | null;
    children: { id: string; title: string; sessionId: string | null }[];
  }[];
  workspaceDocs: { id: string; title: string; sessionId: string | null }[];
  files: { id: string; title: string; href: string; sessionId: string | null }[];
  assignments: {
    id: string;
    title: string;
    dueAt: string | Date | null;
    points: number | null;
    sessionSequence: number | null;
    mySubmittedAt: string | Date | null;
    myGrade: string | null;
    myScore: number | null;
    graded?: boolean;
    needsRegrade?: boolean;
  }[];
  threads: DiscussionPost[];
  myFeedback: {
    feedback: string;
    updatedAt: string | Date | null;
    authorName: string | null;
  } | null;
  myCertificateId: string | null;
  currentUserId: string;
  currentUserName: string;
  isManager: boolean;
};

type DiscussionPost = {
  id: string;
  body: string;
  createdAt: string | Date;
  authorId: string;
  authorName: string;
  isInstructor: boolean;
  replies?: DiscussionPost[];
};

const TABS = [
  { key: "overview", label: "Overview", icon: LayoutGrid },
  { key: "sessions", label: "Sessions", icon: CalendarDays },
  { key: "discussions", label: "Discussions", icon: MessagesSquare },
  { key: "people", label: "People", icon: Users },
] as const;

const ATTENDANCE_TONE: Record<string, PillTone> = {
  Present: "success",
  Absent: "danger",
  Excused: "warning",
};

export function resolveHubTab(raw: string | null): (typeof TABS)[number]["key"] {
  if (raw === "timeline") return "sessions";
  return TABS.find((t) => t.key === raw)?.key ?? "overview";
}

export function CourseHub({
  data,
  basePath,
  collabToken,
}: {
  data: HubData;
  basePath: string;
  collabToken?: string | null;
}) {
  const chrome = useOsChrome();
  const [searchParams, setSearchParams] = useSearchParams();
  const tz = useUserTimeZone();
  const journeysOn = useFeatureFlag("onboarding-journeys");
  const journey = !basePath.startsWith("/portal")
    ? data.journey
    : journeysOn && data.journey
      ? withJourneyBase(data.journey, portalJourneyPath(data.offering.id))
      : null;
  const tab = resolveHubTab(searchParams.get("tab"));
  const announcements = data.announcements.filter((a) => a.kind === "Announcement");
  const earlierPosts = data.announcements.filter((a) => a.kind !== "Announcement");

  const openAssignments = data.isManager
    ? 0
    : data.assignments.filter(
        (a) => !a.mySubmittedAt && (!a.dueAt || new Date(a.dueAt) > new Date()),
      ).length;

  return (
    <div className="flex flex-col gap-5">
      <PageTabRow
        label="Course sections"
        tabs={TABS.map((t) => ({
          label: t.label,
          icon: t.icon,
          active: tab === t.key,
          count: t.key === "sessions" && openAssignments > 0 ? openAssignments : undefined,
          onClick: () => setSearchParams({ tab: t.key }, { replace: true, preventScrollReset: true }),
        }))}
      />

      {tab === "sessions" && (
        <SessionTimeline
          sessions={data.sessions}
          myAttendance={data.myAttendance}
          materials={data.materials}
          assignments={data.assignments}
          sharedDocs={data.workspaceDocs}
          files={data.files}
          journeyModules={journey?.modules ?? []}
          basePath={basePath}
          tz={tz}
          isManager={data.isManager}
        />
      )}

      {tab === "people" && (
        <PeopleTab instructors={data.instructors} classmates={data.classmates} />
      )}

      {tab === "overview" && (
        <div className="flex flex-col gap-5">
          {journey && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-os-card bg-os-card px-5 py-4 border border-os-container">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-widest text-os-grey">Course journey</p>
                <p className="mt-1 truncate font-heading text-[17px] font-semibold text-foreground">{journey.title}</p>
                {journey.total > 0 && (
                  <p className="mt-1 text-xs text-os-grey">
                    {journey.done} of {journey.total} modules complete
                  </p>
                )}
              </div>
              <Link to={journey.href} className={cn(buttonClasses("primary", "sm"), "shrink-0")}>
                {journey.started ? "Continue journey" : "Start journey"}
              </Link>
            </section>
          )}
          {data.myCertificateId && (
            <section className="flex items-center justify-between gap-4 rounded-os-card bg-os-accent/10 px-5 py-4">
              <p className="flex items-center gap-2 text-sm text-foreground">
                <GraduationCap className="h-4 w-4 shrink-0 text-os-accent" aria-hidden />
                You completed this course. Your certificate is ready.
              </p>
              <a
                href={`/education/certificates/${data.myCertificateId}`}
                className={buttonClasses("primary", "sm") + " shrink-0"}
              >
                View certificate
              </a>
            </section>
          )}
          {data.myFeedback && (
            <section className="rounded-os-card bg-os-accent/10 p-5">
              <p className="text-xs font-semibold text-os-accent">
                Instructor feedback
                {data.myFeedback.authorName ? ` · ${data.myFeedback.authorName}` : ""}
              </p>
              <p className="text-sm text-foreground whitespace-pre-wrap mt-1">
                {data.myFeedback.feedback}
              </p>
            </section>
          )}
          <section className="rounded-os-card bg-os-card p-5 border border-os-container">
            <h2 className={chrome.sectionTitle}>
              About this course
            </h2>
            {data.offering.descriptionHtml ? (
              <div
                className="prose prose-sm dark:prose-invert mt-2 max-w-none"
                dangerouslySetInnerHTML={{ __html: data.offering.descriptionHtml }}
              />
            ) : (
              <p className="mt-2 text-sm text-os-grey italic">
                No description yet.
              </p>
            )}
          </section>

        </div>
      )}

      {tab === "discussions" && (
        <div className="flex flex-col gap-6">
          {announcements.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className={chrome.sectionTitle}>Announcements</h2>
              <OfferingDiscussion posts={announcements} currentUserId={data.currentUserId} readOnly />
            </section>
          )}
          <section className="flex flex-col gap-3">
            <h2 className={chrome.sectionTitle}>Discussion</h2>
            <DiscussionBoard
              threads={data.threads}
              currentUserId={data.currentUserId}
              isManager={data.isManager}
            />
          </section>
          {earlierPosts.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className={chrome.sectionTitle}>Earlier posts</h2>
              <OfferingDiscussion posts={earlierPosts} currentUserId={data.currentUserId} readOnly />
            </section>
          )}
        </div>
      )}
    </div>
  );
}

// A single thing attached to a session or the whole course on the student
// timeline: a read-only material page, a co-edited shared doc, or an uploaded
// file. These three live together instead of in separate Materials /
// shared-doc / Files buckets.
type TimelineResource =
  | { kind: "material"; id: string; title: string }
  | { kind: "shared"; id: string; title: string }
  | { kind: "file"; id: string; title: string; href: string };

const RESOURCE_ICON = { material: FileText, shared: Users, file: Paperclip } as const;

/** Inline resource link, used under a session row. Files open the Drive viewer
 *  in a new tab; materials + shared docs open their in-app page. */
function ResourceChip({ r, basePath }: { r: TimelineResource; basePath: string }) {
  const Icon = RESOURCE_ICON[r.kind];
  const className = "inline-flex items-center gap-1 text-os-accent hover:underline";
  const inner = (
    <>
      <Icon className="h-3 w-3" aria-hidden />
      {r.title}
      {r.kind === "shared" && (
        <span className="rounded-full bg-os-accent/15 px-1.5 text-[9px] font-semibold uppercase tracking-wide text-os-accent">
          Shared
        </span>
      )}
    </>
  );
  if (r.kind === "file") {
    return (
      <a href={r.href} target="_blank" rel="noreferrer" className={className}>
        {inner}
      </a>
    );
  }
  return (
    <Link to={`${basePath}/page/${r.id}`} className={className}>
      {inner}
    </Link>
  );
}

/** Full-width resource card, used in the "Whole course" group. */
function ResourceCard({ r, basePath }: { r: TimelineResource; basePath: string }) {
  const Icon = RESOURCE_ICON[r.kind];
  const className =
    "group flex items-center gap-3 rounded-os-card bg-os-card px-5 py-3.5 transition-colors hover:bg-os-card-hover border border-os-container";
  const inner = (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-os-item bg-os-accent/10 text-os-accent">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground group-hover:text-[color:var(--area,var(--color-os-accent))]">
        {r.title}
      </span>
      {r.kind === "shared" && (
        <span className="shrink-0 rounded-full bg-os-accent/15 px-2 py-0.5 text-[10px] font-semibold text-os-accent">
          Shared
        </span>
      )}
      <ChevronRight
        className="h-4 w-4 shrink-0 text-os-grey/60 group-hover:text-[color:var(--area,var(--color-os-accent))]"
        aria-hidden
      />
    </>
  );
  if (r.kind === "file") {
    return (
      <a href={r.href} target="_blank" rel="noreferrer" className={className}>
        {inner}
      </a>
    );
  }
  return (
    <Link to={`${basePath}/page/${r.id}`} className={className}>
      {inner}
    </Link>
  );
}

/** Canvas-style roster: instructors and students, each as an avatar row. */
function PeopleTab({
  instructors,
  classmates,
}: {
  instructors: HubData["instructors"];
  classmates: HubData["classmates"];
}) {
  const chrome = useOsChrome();
  const Group = ({
    label,
    people,
  }: {
    label: string;
    people: { id: string; name: string; photoUrl: string | null; isMe?: boolean; role?: string }[];
  }) => (
    <section>
      <h2 className={cn(chrome.sectionTitle, "mb-3")}>
        {label} · {people.length}
      </h2>
      <ul className="divide-y divide-os-container rounded-os-card bg-os-card border border-os-container">
        {people.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
            <Avatar photoUrl={p.photoUrl} name={p.name} size="sm" />
            <span className="text-sm font-medium text-foreground">{p.name}</span>
            {p.isMe && (
              <span className="rounded-full bg-os-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-os-accent">
                You
              </span>
            )}
            {p.role && <span className="ml-auto text-xs text-os-grey">{p.role}</span>}
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="flex flex-col gap-5">
      {instructors.length > 0 && (
        <Group
          label={instructors.length === 1 ? "Instructor" : "Instructors"}
          people={instructors.map((i) => ({ ...i, role: "Instructor" }))}
        />
      )}
      <Group label="Students" people={classmates} />
    </div>
  );
}

type DiscussionResult = { ok?: boolean; error?: string };

function useDiscussionFetcher() {
  const fetcher = useFetcher<DiscussionResult>();
  const pending = fetcher.state !== "idle";
  const error = !pending ? fetcher.data?.error : undefined;
  return { fetcher, pending, error };
}

function FormError({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-2 text-xs text-os-red">
      {error}
    </p>
  );
}

function NewPostForm() {
  const { fetcher, pending, error } = useDiscussionFetcher();
  const [body, setBody] = useState("");
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setBody("");
  }, [fetcher.state, fetcher.data]);
  return (
    <fetcher.Form method="post" className="os-form rounded-os-card bg-os-card p-5 border border-os-container">
      <input type="hidden" name="intent" value="post-discussion" />
      <TextArea
        name="body"
        required
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Ask a question or share something with the class…"
      />
      <FormError error={error} />
      <div className="mt-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Posting…" : "Post"}
        </Button>
      </div>
    </fetcher.Form>
  );
}

export function DiscussionBoard({
  threads,
  currentUserId,
  isManager,
}: {
  threads: DiscussionPost[];
  currentUserId: string;
  isManager: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <NewPostForm />

      {threads.map((t) => (
        <div key={t.id} className="rounded-os-card bg-os-card p-5 border border-os-container">
          <PostBody
            post={t}
            currentUserId={currentUserId}
            isManager={isManager}
          />
          <div className="mt-3 ml-5 flex flex-col gap-3 border-l-2 border-os-container pl-4">
            {(t.replies ?? []).map((r) => (
              <PostBody
                key={r.id}
                post={r}
                currentUserId={currentUserId}
                isManager={isManager}
              />
            ))}
            <ReplyForm parentId={t.id} />
          </div>
        </div>
      ))}
      {threads.length === 0 && (
        <p className="text-sm text-os-grey italic">
          No posts yet. Start the discussion above.
        </p>
      )}
    </div>
  );
}

function PostBody({
  post,
  currentUserId,
  isManager,
}: {
  post: DiscussionPost;
  currentUserId: string;
  isManager: boolean;
}) {
  const tz = useUserTimeZone();
  const { confirm } = useDialog();
  const { fetcher, pending, error } = useDiscussionFetcher();
  return (
    <div>
      <div className="text-xs text-os-grey flex items-center gap-2">
        <span className="font-semibold text-foreground">{post.authorName}</span>
        {post.isInstructor && (
          <Pill size="xs" tone="accent">
            Instructor
          </Pill>
        )}
        {formatDateTime(post.createdAt, tz)}
        {(post.authorId === currentUserId || isManager) && (
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              const ok = await confirm({
                title: "Delete this post?",
                description: "Its replies go with it. This can't be undone.",
                confirmLabel: "Delete",
                tone: "destructive",
              });
              if (ok) fetcher.submit({ intent: "delete-discussion", postId: post.id }, { method: "post" });
            }}
            className="text-[11px] text-os-grey hover:text-destructive underline disabled:opacity-60"
          >
            {pending ? "Deleting…" : "Delete"}
          </button>
        )}
      </div>
      <p className="text-sm text-foreground whitespace-pre-wrap mt-1">{post.body}</p>
      <FormError error={error} />
    </div>
  );
}

function ReplyForm({ parentId }: { parentId: string }) {
  const [open, setOpen] = useState(false);
  const { fetcher, pending, error } = useDiscussionFetcher();
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setOpen(false);
  }, [fetcher.state, fetcher.data]);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start text-xs text-os-grey hover:text-foreground underline"
      >
        Reply
      </button>
    );
  }
  return (
    <fetcher.Form method="post" className="flex flex-col gap-2">
      <input type="hidden" name="intent" value="post-discussion" />
      <input type="hidden" name="parentId" value={parentId} />
      <TextArea
        name="body"
        required
        rows={2}
        autoFocus
        placeholder="Write a reply…"
      />
      <FormError error={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {pending ? "Replying…" : "Reply"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </fetcher.Form>
  );
}

/** One-tap self-check-in on an open session row. Posts to the same endpoint the projected QR opens. */
function SessionCheckInButton({
  sessionId,
  initialPresent,
}: {
  sessionId: string;
  initialPresent: boolean;
}) {
  const [present, setPresent] = useState(initialPresent);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function checkIn() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/education/sessions/${sessionId}/check-in`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        setError(j?.error ?? "Check-in failed");
        return;
      }
      setPresent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  if (present) {
    return <span className="text-xs font-semibold text-os-accent">✓ Checked in</span>;
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" size="sm" onClick={checkIn} disabled={submitting}>
        {submitting ? "Checking in…" : "Check in"}
      </Button>
      {error && <span className="text-[11px] text-destructive">{error}</span>}
    </div>
  );
}

function SessionTimeline({
  sessions,
  myAttendance,
  materials,
  assignments,
  sharedDocs,
  files,
  journeyModules,
  basePath,
  tz,
  isManager,
}: {
  sessions: HubData["sessions"];
  myAttendance?: HubData["myAttendance"];
  materials: HubData["materials"];
  assignments: HubData["assignments"];
  /** Co-edited docs + uploaded files placed on the timeline. */
  sharedDocs: HubData["workspaceDocs"];
  files: HubData["files"];
  journeyModules: NonNullable<NonNullable<HubData["journey"]>["modules"]>;
  basePath: string;
  tz: string;
  isManager: boolean;
}) {
  const now = new Date();
  const today = toDatetimeLocal(now, tz).slice(0, 10);
  const calendarSessions = useMemo<CalendarSession[]>(
    () =>
      sessions.map((s) => {
        const start = splitLocal(toDatetimeLocal(s.datetime, tz));
        const end = s.endsAt ? splitLocal(toDatetimeLocal(s.endsAt, tz)) : null;
        return {
          id: s.id,
          day: start.day,
          start: start.time,
          end: end && end.day === start.day ? end.time : null,
          label: s.title ? `${s.sequence}. ${s.title}` : `Session ${s.sequence}`,
          location: s.location,
        };
      }),
    [sessions],
  );
  const [view, setView] = useState<CalendarView>("list");
  const [focusDay, setFocusDay] = useState(() => initialFocusDay(calendarSessions, today));
  const [openId, setOpenId] = useState<string | null>(null);
  const titleId = useId();
  const step = (dir: 1 | -1) => {
    if (view === "week") return setFocusDay(addDays(focusDay, 7 * dir));
    const next = shiftMonth(monthOf(focusDay), dir);
    setFocusDay(ymd(next.year, next.month, 1));
  };
  // Flatten the 2-level materials tree; folders themselves aren't openable.
  const flatMaterials = materials.flatMap((m) => [
    { id: m.id, title: m.title, sessionId: m.sessionId, isFolder: m.isFolder },
    ...m.children.map((c) => ({ id: c.id, title: c.title, sessionId: c.sessionId, isFolder: false })),
  ]);
  // Files open in the member file viewer (/documents/file/:id); the portal shell
  // bounces Dartmouth students there, so on the portal surface they go through
  // the enrollment-gated portal file route instead.
  const fileHref = (id: string) =>
    basePath.startsWith("/portal") ? `${basePath}/file/${id}` : `/documents/file/${id}`;
  // Every timeline resource (material / shared doc / file) reduced to one shape,
  // tagged with the session it belongs to (null = whole course).
  const allResources: (TimelineResource & { sessionId: string | null })[] = [
    ...flatMaterials
      .filter((f) => !f.isFolder)
      .map((m) => ({ kind: "material" as const, id: m.id, title: m.title, sessionId: m.sessionId })),
    ...sharedDocs.map((d) => ({ kind: "shared" as const, id: d.id, title: d.title, sessionId: d.sessionId })),
    ...files.map((f) => ({ kind: "file" as const, id: f.id, title: f.title, href: fileHref(f.id), sessionId: f.sessionId })),
  ];
  const resourcesForSession = (sid: string) => allResources.filter((r) => r.sessionId === sid);
  const generalResources = allResources.filter((r) => r.sessionId == null);
  const assignmentsForSession = (seq: number) =>
    assignments.filter((a) => a.sessionSequence === seq);
  const generalAssignments = assignments.filter((a) => a.sessionSequence == null);

  const present = myAttendance?.attended ?? sessions.filter((s) => s.myAttendance === "Present").length;
  const held = myAttendance?.held ?? sessions.filter((s) => isSessionPast(s, now)).length;
  const submitted = assignments.filter((a) => a.mySubmittedAt).length;
  const nextId =
    sessions
      .filter((s) => isSessionUpcoming(s, now))
      .sort((a, b) => +new Date(a.datetime) - +new Date(b.datetime))[0]?.id ?? null;
  const nextSession = sessions.find((s) => s.id === nextId) ?? null;

  const sessionCard = (s: HubData["sessions"][number]) => {
    const past = isSessionPast(s, now);
    const isNext = s.id === nextId;
    const res = resourcesForSession(s.id);
    const asgs = assignmentsForSession(s.sequence);
    const linked = new Set(s.journeyModuleIds ?? []);
    const mods = journeyModules.filter((m) => linked.has(m.id));
    return (
      <div className="flex items-start gap-3">
        <SessionDot present={s.myAttendance === "Present"} past={past} isNext={isNext} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">
              {s.title ? `${s.sequence}. ${s.title}` : `Session ${s.sequence}`}
            </p>
            {s.myAttendance ? (
              <Pill size="sm" tone={ATTENDANCE_TONE[s.myAttendance] ?? "neutral"}>
                {s.myAttendance}
              </Pill>
            ) : !isManager && s.checkInOpen ? (
              <SessionCheckInButton sessionId={s.id} initialPresent={false} />
            ) : null}
          </div>
          <p className="text-xs text-os-grey">
            {formatSessionWhen(s.datetime, s.endsAt, tz)}
            {s.location ? ` · ${s.location}` : ""}
          </p>
          {s.notes && (
            <p className="mt-1 text-xs text-os-grey/90 whitespace-pre-line">
              {s.notes}
            </p>
          )}
          {(res.length > 0 || s.recordingUrl) && (
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
              {res.map((r) => (
                <ResourceChip key={`${r.kind}-${r.id}`} r={r} basePath={basePath} />
              ))}
              {s.recordingUrl && (
                <a
                  href={s.recordingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-os-accent hover:underline"
                >
                  <PlayCircle className="h-3 w-3" aria-hidden />
                  Recording
                </a>
              )}
            </div>
          )}
          {mods.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              {mods.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-2">
                  {m.done && <Check className="h-3 w-3 text-os-green" aria-label="Finished" />}
                  <span className="text-foreground">{m.title}</span>
                  <Link to={m.href} className={buttonClasses("secondary", "sm")}>
                    {m.done ? "Review module" : "Start module"}
                  </Link>
                </span>
              ))}
            </div>
          )}
          {asgs.map((a) => (
            <AssignmentRow key={a.id} a={a} basePath={basePath} tz={tz} />
          ))}
        </div>
      </div>
    );
  };
  const openSession = sessions.find((s) => s.id === openId) ?? null;

  if (sessions.length === 0 && allResources.length === 0 && assignments.length === 0) {
    return (
      <div className="rounded-os-card bg-os-card border border-os-container">
        <EmptyState art="term-calendar" title="Nothing scheduled yet">
          Sessions, materials and assignments show up here once your instructor adds them.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header strip: where the student stands + what's next. */}
      {sessions.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-os-card bg-os-card px-5 py-3.5 text-sm border border-os-container">
          <span className="text-foreground">
            <strong className="font-semibold">
              {present}/{held}
            </strong>{" "}
            <span className="text-os-grey">
              attended{held < sessions.length ? " so far" : ""}
            </span>
          </span>
          {assignments.length > 0 && (
            <span className="text-foreground">
              <strong className="font-semibold">
                {submitted}/{assignments.length}
              </strong>{" "}
              <span className="text-os-grey">submitted</span>
            </span>
          )}
          {nextSession && (
            <span className="text-os-grey">
              next: {nextSession.title ? nextSession.title : `Session ${nextSession.sequence}`} ·{" "}
              {formatSessionWhen(nextSession.datetime, nextSession.endsAt, tz)}
            </span>
          )}
        </div>
      )}

      {sessions.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {view !== "list" && (
            <div className="flex items-center gap-1">
              <IconButton label={view === "week" ? "Previous week" : "Previous month"} icon={ChevronLeft} onClick={() => step(-1)} />
              <IconButton label={view === "week" ? "Next week" : "Next month"} icon={ChevronRight} onClick={() => step(1)} />
              <Button variant="ghost" size="sm" onClick={() => setFocusDay(today)}>
                Today
              </Button>
              <h3 className="ml-2 font-heading text-[17px] font-semibold text-foreground">
                {view === "month" ? formatMonthLabel(monthOf(focusDay)) : formatWeekLabel(focusDay)}
              </h3>
            </div>
          )}
          <div className="ml-auto">
            <Segmented<CalendarView>
              value={view}
              onChange={setView}
              ariaLabel="Session view"
              options={[
                { value: "list", label: "List" },
                { value: "month", label: "Month" },
                { value: "week", label: "Week" },
              ]}
            />
          </div>
        </div>
      )}

      {view === "list" ? (
        <ol className="flex flex-col gap-2">
          {sessions.map((s) => (
            <li
              key={s.id}
              className={cn("rounded-os-card bg-os-card p-5 border border-os-container", s.id === nextId ? "ring-2 ring-os-accent/40" : "")}
            >
              {sessionCard(s)}
            </li>
          ))}
        </ol>
      ) : (
        <div className="pb-6">
          <SessionCalendar view={view} focusDay={focusDay} today={today} sessions={calendarSessions} onOpen={setOpenId} />
        </div>
      )}

      {openSession && (
        <Modal open onClose={() => setOpenId(null)} labelledBy={titleId} containerClassName={modalCardClass("max-w-xl")}>
          <ModalHeader
            titleId={titleId}
            title={calendarSessions.find((c) => c.id === openSession.id)?.label ?? "Session"}
            subtitle={formatDayLabel(splitLocal(toDatetimeLocal(openSession.datetime, tz)).day)}
            onClose={() => setOpenId(null)}
          />
          {sessionCard(openSession)}
        </Modal>
      )}

      {(generalResources.length > 0 || generalAssignments.length > 0) && (
        <section className="rounded-os-card bg-os-card p-5 border border-os-container">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-os-grey">
            Whole course
          </h3>
          <div className="flex flex-col gap-2">
            {generalResources.map((r) => (
              <ResourceCard key={`${r.kind}-${r.id}`} r={r} basePath={basePath} />
            ))}
            {generalAssignments.map((a) => (
              <AssignmentRow key={a.id} a={a} basePath={basePath} tz={tz} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function SessionDot({
  present,
  past,
  isNext,
}: {
  present: boolean;
  past: boolean;
  isNext: boolean;
}) {
  if (present) {
    return (
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-os-accent text-os-on-accent">
        <Check className="h-3 w-3" aria-hidden />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "mt-0.5 h-5 w-5 shrink-0 rounded-full border-2",
        isNext ? "border-os-accent" : past ? "border-os-grey/40" : "border-os-container",
      )}
      aria-hidden
    />
  );
}

function AssignmentRow({
  a,
  basePath,
  tz,
}: {
  a: HubData["assignments"][number];
  basePath: string;
  tz: string;
}) {
  const graded = a.graded ?? (a.myGrade != null || a.myScore != null);
  const overdue = !a.mySubmittedAt && a.dueAt != null && new Date(a.dueAt) < new Date();
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className="text-os-grey">Assignment:</span>
      <Link
        to={`${basePath}/assignments/${a.id}`}
        className="font-medium text-foreground hover:text-[color:var(--area,var(--color-os-accent))]"
      >
        {a.title}
      </Link>
      {graded ? (
        <Pill size="sm" tone="success">
          {a.myScore != null && a.points != null
            ? `${a.myScore}/${a.points}`
            : (a.myGrade ?? (a.myScore != null ? String(a.myScore) : "Graded"))}
        </Pill>
      ) : null}
      {a.needsRegrade ? (
        <Pill size="sm" tone="warning">
          Resubmitted, awaiting regrade
        </Pill>
      ) : graded ? null : a.mySubmittedAt ? (
        <Pill size="sm" tone="accent">
          Submitted
        </Pill>
      ) : (
        <>
          <span className={overdue ? "font-medium text-destructive" : "text-os-grey"}>
            {a.dueAt ? `due ${formatDateTime(a.dueAt, tz)}` : "no due date"}
          </span>
          <Link
            to={`${basePath}/assignments/${a.id}`}
            className="font-semibold text-os-accent hover:underline"
          >
            Open
          </Link>
        </>
      )}
    </div>
  );
}

