import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import { CalendarDays, Check, FileText, GraduationCap, LayoutGrid, MessagesSquare, Paperclip, PlayCircle, Reply, Users } from "lucide-react";
import { PageTabRow } from "~/components/os-page";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Notice } from "~/components/ui/Notice";
import { Pill, StatusTag } from "~/components/ui/Pill";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { TextArea } from "~/components/ui/TextArea";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatDateTime, formatDeadline, formatSessionWhen } from "~/lib/display";
import { APPLICATION_TZ } from "~/lib/timezone";
import { CourseHeader } from "~/education/components/course/CourseHeader";
import { AboutCourse, FactRows, NextSession, nextUp, sessionName } from "~/education/components/course/parts";
import { WithdrawCourse } from "~/education/components/course/WithdrawCourse";
import { OfferingPhotoGallery, type OfferingPhoto } from "~/education/components/OfferingPhotos";
import type { CourseHeaderData } from "~/education/lib/offering-page.server";
import { COURSE_TAB_LABELS, resolveCourseTab, STUDENT_TABS } from "~/education/lib/studio-model";
import { portalJourneyPath, withJourneyBase } from "~/journeys/lib/paths";
import { OfferingDiscussion, type DiscussionPost as OfferingDiscussionPost } from "./OfferingDiscussion";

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
  myAttendance?: { attended: number; held: number; unmarked: number; total: number };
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

export const TAB_ICONS = {
  overview: LayoutGrid,
  sessions: CalendarDays,
  discussions: MessagesSquare,
  people: Users,
} as const;

export const tabHref = (tab: string) => (tab === "overview" ? "?" : `?tab=${tab}`);

/** The course as an enrolled student sees it, in the member app and the portal. */
export function CourseHub({
  course,
  data,
  basePath,
  preview = false,
  headerAction,
}: {
  course: CourseHeaderData & { photos?: OfferingPhoto[] };
  data: HubData;
  basePath: string;
  preview?: boolean;
  headerAction?: ReactNode;
}) {
  const [searchParams] = useSearchParams();
  const journey = !basePath.startsWith("/portal")
    ? data.journey
    : data.journey
      ? withJourneyBase(data.journey, portalJourneyPath(data.offering.id))
      : null;
  const tab = resolveCourseTab(searchParams.get("tab"), "student");
  const as = preview ? "as=student" : "";
  const href = (t: string) => {
    const query = [as, t === "overview" ? "" : `tab=${t}`].filter(Boolean).join("&");
    return `${basePath}${query ? `?${query}` : ""}`;
  };
  const counts = { discussions: data.threads.length, people: data.classmates.length } as Record<string, number>;

  return (
    <div className="flex flex-col gap-6">
      <CourseHeader course={course} action={headerAction} />
      <PageTabRow
        label="Course"
        tabs={STUDENT_TABS.map((t) => ({
          label: COURSE_TAB_LABELS[t],
          icon: TAB_ICONS[t],
          active: tab === t,
          count: counts[t] || undefined,
          href: href(t),
        }))}
      />

      {tab === "overview" && (
        <StudentOverview course={course} data={data} journey={journey} basePath={basePath} preview={preview} sessionsHref={href("sessions")} />
      )}
      {tab === "sessions" && <StudentSessions data={data} journeyModules={journey?.modules ?? []} basePath={basePath} />}
      {tab === "people" && <CoursePeople instructors={data.instructors} classmates={data.classmates} />}
      {tab === "discussions" && (
        <CourseDiscussions
          announcements={data.announcements}
          threads={data.threads}
          currentUserId={data.currentUserId}
          isManager={data.isManager}
        />
      )}
    </div>
  );
}

function StudentOverview({
  course,
  data,
  journey,
  basePath,
  preview,
  sessionsHref,
}: {
  course: CourseHeaderData & { photos?: OfferingPhoto[] };
  data: HubData;
  journey: HubData["journey"];
  basePath: string;
  preview: boolean;
  sessionsHref: string;
}) {
  const next = nextUp(data.sessions);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_304px]">
      <div className="flex min-w-0 flex-col gap-6">
        {data.myCertificateId && (
          <Notice
            tone="success"
            icon={GraduationCap}
            action={
              <a href={`/education/certificates/${data.myCertificateId}`} className={buttonClasses("primary")}>
                View certificate
              </a>
            }
          >
            You completed this course. Your certificate is ready.
          </Notice>
        )}
        {next && (
          <NextSession
            session={next}
            zone
            action={
              <Link to={`${sessionsHref}#session-${next.id}`} className={buttonClasses("primary")}>
                Open session
              </Link>
            }
          />
        )}
        {journey && (
          <section className="flex flex-col gap-3">
            <SectionHeading title="Journey" />
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-os-card border border-border bg-card px-5 py-4">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{journey.title}</p>
                {journey.total > 0 && (
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {journey.done} of {journey.total} modules done
                  </p>
                )}
              </div>
              <Link to={journey.href} className={buttonClasses("secondary")}>
                {journey.started ? "Continue" : "Start journey"}
              </Link>
            </div>
          </section>
        )}
        {data.myFeedback && (
          <section className="flex flex-col gap-3">
            <SectionHeading title="Feedback from your instructor" hint={data.myFeedback.authorName} />
            <p className="whitespace-pre-wrap rounded-os-card border border-border bg-card px-5 py-4 text-sm text-foreground">
              {data.myFeedback.feedback}
            </p>
          </section>
        )}
        <AboutCourse html={data.offering.descriptionHtml} empty="No description yet." />
        <OfferingPhotoGallery photos={course.photos ?? []} />
      </div>

      <YourProgress course={course} data={data} preview={preview} basePath={basePath} />
    </div>
  );
}

function certificateLine(needed: number, attended: number, left: number): string {
  const more = needed - attended;
  if (more <= 0) return "You've attended enough";
  return more > left ? "Not enough sessions left" : `Attend ${more} more`;
}

function YourProgress({
  course,
  data,
  preview,
  basePath,
}: {
  course: CourseHeaderData;
  data: HubData;
  preview: boolean;
  basePath: string;
}) {
  const { attended = 0, held = 0, unmarked = 0, total = 0 } = data.myAttendance ?? {};
  const handedIn = data.assignments.filter((a) => a.mySubmittedAt).length;
  const rows = [
    ["Attended", held === 0 ? "No sessions yet" : `${attended} of ${held}${held < total ? " so far" : ""}`],
    data.assignments.length > 0 && ["Assignments", `${handedIn} of ${data.assignments.length} handed in`],
    course.sessionsForCertificate !== null &&
      total > 0 && ["For a certificate", certificateLine(course.sessionsForCertificate, attended, total - held + unmarked)],
  ].filter(Boolean) as [string, string][];
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading title="Your progress" />
      <div className="rounded-os-card border border-border bg-card px-5 py-4">
        {preview ? (
          <p className="text-sm text-muted-foreground">Each student sees their own attendance and assignments here.</p>
        ) : (
          <>
            <FactRows rows={rows} />
            <WithdrawCourse title={course.title} status="Approved" sessions={course.sessions} action={basePath} className="mt-4 border-t border-border pt-3" />
          </>
        )}
      </div>
    </section>
  );
}

/** Announcements, then the board. Managers write announcements, students only read them. */
export function CourseDiscussions({
  announcements: posts,
  threads,
  currentUserId,
  isManager,
  canAnnounce = false,
}: {
  announcements: OfferingDiscussionPost[];
  threads: DiscussionPost[];
  currentUserId: string;
  isManager: boolean;
  canAnnounce?: boolean;
}) {
  const announcements = posts.filter((a) => a.kind === "Announcement");
  const earlierPosts = posts.filter((a) => a.kind !== "Announcement");
  return (
    <div className="flex max-w-reading flex-col gap-8">
      {(announcements.length > 0 || canAnnounce) && (
        <OfferingDiscussion title="Announcements" posts={announcements} currentUserId={currentUserId} canAnnounce={canAnnounce} readOnly={!canAnnounce} />
      )}
      <section className="flex flex-col gap-3">
        <SectionHeading title="Discussion" />
        <DiscussionBoard threads={threads} currentUserId={currentUserId} isManager={isManager} />
      </section>
      {earlierPosts.length > 0 && (
        <OfferingDiscussion title="Earlier posts" posts={earlierPosts} currentUserId={currentUserId} readOnly={!canAnnounce} canAnnounce={canAnnounce} compose={false} />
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
  const className = "inline-flex items-center gap-1 text-os-accent-ink hover:underline";
  const inner = (
    <>
      <Icon className="size-icon-sm" aria-hidden />
      {r.title}
      {r.kind === "shared" && <Pill>Students can edit</Pill>}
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

/** Instructors, then students, each with their photo. */
export function CoursePeople({
  instructors,
  classmates,
}: {
  instructors: HubData["instructors"];
  classmates: { id: string; name: string; photoUrl: string | null; isMe?: boolean }[];
}) {
  const group = (label: string, people: { id: string; name: string; photoUrl: string | null; isMe?: boolean }[]) => (
    <section className="flex flex-col gap-3">
      <SectionHeading title={label} count={people.length} />
      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">No students yet.</p>
      ) : (
        <ul className={ROWS_CLASS}>
          {people.map((p) => (
            <li key={p.id} className={cn(ROW_CLASS, "flex items-center gap-3 px-4 py-2.5")}>
              <Avatar photoUrl={p.photoUrl} name={p.name} size="sm" />
              <span className="text-sm font-medium text-foreground">{p.name}</span>
              {p.isMe && <Pill>You</Pill>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  if (instructors.length + classmates.length === 0) {
    return (
      <EmptyState art="people-row" title="Nobody here yet">
        Instructors and enrolled students show up here.
      </EmptyState>
    );
  }
  return (
    <div className="flex max-w-reading flex-col gap-6">
      {instructors.length > 0 && group(instructors.length === 1 ? "Instructor" : "Instructors", instructors)}
      {group("Students", classmates)}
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
    <p role="alert" className="mt-2 text-xs text-destructive">
      {error}
    </p>
  );
}

function NewPostForm() {
  const { fetcher, pending, error } = useDiscussionFetcher();
  const [body, setBody] = useState("");
  const sent = useRef("");
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setBody((now) => (now === sent.current ? "" : now));
  }, [fetcher.state, fetcher.data]);
  return (
    <fetcher.Form
      method="post"
      onSubmit={() => {
        sent.current = body;
      }}
      className="os-form rounded-os-card bg-card p-5 border border-border"
    >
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
        <Button type="submit" pending={pending}>
          Post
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
        <div key={t.id} className="rounded-os-card bg-card p-5 border border-border">
          <PostBody
            post={t}
            currentUserId={currentUserId}
            isManager={isManager}
          />
          <div className="mt-3 ml-5 flex flex-col gap-3 border-l-2 border-border pl-4">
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
      {threads.length === 0 && <p className="text-sm text-muted-foreground">No posts yet. Start the discussion above.</p>}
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
      <div className="text-xs text-muted-foreground flex items-center gap-2">
        <span className="font-semibold text-foreground">{post.authorName}</span>
        {post.isInstructor && (
          <Pill>
            Instructor
          </Pill>
        )}
        {formatDateTime(post.createdAt, tz)}
        {(post.authorId === currentUserId || isManager) && (
          <Button
            variant="ghost"
            size="sm"
            tone="danger"
            pending={pending}
            onClick={async () => {
              const ok = await confirm({
                title: "Delete this post?",
                description: "Its replies go with it. This can't be undone.",
                confirmLabel: "Delete",
                tone: "destructive",
              });
              if (ok) fetcher.submit({ intent: "delete-discussion", postId: post.id }, { method: "post" });
            }}
          >
            Delete
          </Button>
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
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const sent = useRef("");
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok && boxRef.current?.value === sent.current) setOpen(false);
  }, [fetcher.state, fetcher.data]);
  if (!open) {
    return (
      <Button variant="ghost" size="sm" className="self-start" onClick={() => setOpen(true)}>
        <Reply className="size-icon-sm" aria-hidden />
        Reply
      </Button>
    );
  }
  return (
    <fetcher.Form
      method="post"
      onSubmit={() => {
        sent.current = boxRef.current?.value ?? "";
      }}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="intent" value="post-discussion" />
      <input type="hidden" name="parentId" value={parentId} />
      <TextArea
        ref={boxRef}
        name="body"
        required
        rows={2}
        autoFocus
        placeholder="Write a reply…"
      />
      <FormError error={error} />
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" pending={pending}>
          Reply
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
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
    return <StatusTag word="Present">Checked in</StatusTag>;
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" onClick={checkIn} pending={submitting}>
        Check in
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}

function StudentSessions({
  data,
  journeyModules,
  basePath,
}: {
  data: HubData;
  journeyModules: NonNullable<NonNullable<HubData["journey"]>["modules"]>;
  basePath: string;
}) {
  const { sessions, materials, assignments, workspaceDocs, files, isManager } = data;
  const now = new Date();
  // Files open in the member file viewer; the portal shell bounces Dartmouth students there, so they get the enrollment-gated portal route.
  const fileHref = (id: string) => (basePath.startsWith("/portal") ? `${basePath}/file/${id}` : `/documents/file/${id}`);
  const resources: (TimelineResource & { sessionId: string | null })[] = [
    ...materials.flatMap((m) => [
      ...(m.isFolder ? [] : [{ kind: "material" as const, id: m.id, title: m.title, sessionId: m.sessionId }]),
      ...m.children.map((c) => ({ kind: "material" as const, id: c.id, title: c.title, sessionId: c.sessionId })),
    ]),
    ...workspaceDocs.map((d) => ({ kind: "shared" as const, id: d.id, title: d.title, sessionId: d.sessionId })),
    ...files.map((f) => ({ kind: "file" as const, id: f.id, title: f.title, href: fileHref(f.id), sessionId: f.sessionId })),
  ];
  const general = resources.filter((r) => r.sessionId == null);
  const generalAssignments = assignments.filter((a) => a.sessionSequence == null);
  const nextId = nextUp(sessions, now)?.id ?? null;

  if (sessions.length === 0 && resources.length === 0 && assignments.length === 0) {
    return (
      <EmptyState art="term-calendar" title="Nothing scheduled yet">
        Sessions, materials and assignments show up here once your instructor adds them.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {sessions.length > 0 && (
        <ol className={ROWS_CLASS}>
          {sessions.map((s) => {
            const res = resources.filter((r) => r.sessionId === s.id);
            const linked = new Set(s.journeyModuleIds ?? []);
            return (
              <li key={s.id} id={`session-${s.id}`} className={cn(ROW_CLASS, "flex scroll-mt-20 items-start gap-4 px-5 py-4")}>
                <span className="w-5 shrink-0 text-sm tabular-nums text-muted-foreground">{s.sequence}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{sessionName(s)}</p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {formatSessionWhen(s.datetime, s.endsAt, APPLICATION_TZ)} ET
                        {s.location ? `. ${s.location}` : ""}
                      </p>
                    </div>
                    {s.myAttendance ? (
                      <StatusTag word={s.myAttendance} />
                    ) : !isManager && s.checkInOpen ? (
                      <SessionCheckInButton sessionId={s.id} initialPresent={false} />
                    ) : s.id === nextId ? (
                      <span className="text-sm font-semibold text-os-accent-ink">Next</span>
                    ) : null}
                  </div>
                  {s.notes && <p className="whitespace-pre-line text-sm text-foreground">{s.notes}</p>}
                  {(res.length > 0 || s.recordingUrl) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      {res.map((r) => (
                        <ResourceChip key={`${r.kind}-${r.id}`} r={r} basePath={basePath} />
                      ))}
                      {s.recordingUrl && (
                        <a href={s.recordingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-os-accent-ink hover:underline">
                          <PlayCircle className="size-icon-sm" aria-hidden />
                          Recording
                        </a>
                      )}
                    </div>
                  )}
                  {journeyModules
                    .filter((m) => linked.has(m.id))
                    .map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                        {m.done && <Check className="size-icon-sm text-os-green" aria-label="Finished" />}
                        <span className="text-foreground">{m.title}</span>
                        <Link to={m.href} className="font-semibold text-os-accent-ink hover:underline">
                          {m.done ? "Review module" : "Start module"}
                        </Link>
                      </div>
                    ))}
                  {assignments
                    .filter((a) => a.sessionSequence === s.sequence)
                    .map((a) => (
                      <AssignmentRow key={a.id} a={a} basePath={basePath} />
                    ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {(general.length > 0 || generalAssignments.length > 0) && (
        <section className="flex flex-col gap-3">
          <SectionHeading title="Whole course" />
          <ul className={ROWS_CLASS}>
            {general.map((r) => (
              <li key={`${r.kind}-${r.id}`} className={cn(ROW_CLASS, "px-5 py-3 text-sm")}>
                <ResourceChip r={r} basePath={basePath} />
              </li>
            ))}
            {generalAssignments.map((a) => (
              <li key={a.id} className={cn(ROW_CLASS, "px-5 py-3")}>
                <AssignmentRow a={a} basePath={basePath} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function AssignmentRow({ a, basePath }: { a: HubData["assignments"][number]; basePath: string }) {
  const graded = a.graded ?? (a.myGrade != null || a.myScore != null);
  const overdue = !a.mySubmittedAt && a.dueAt != null && new Date(a.dueAt) < new Date();
  const score = a.myScore != null && a.points != null ? `${a.myScore}/${a.points}` : (a.myGrade ?? (a.myScore != null ? String(a.myScore) : null));
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
      <span className="text-muted-foreground">Assignment</span>
      <Link to={`${basePath}/assignments/${a.id}`} className="font-semibold text-os-accent-ink hover:underline">
        {a.title}
      </Link>
      {graded && <Pill dot="done">{score ?? "Graded"}</Pill>}
      {a.needsRegrade ? (
        <Pill dot="waiting">Resubmitted, awaiting regrade</Pill>
      ) : graded ? null : a.mySubmittedAt ? (
        <StatusTag word="Submitted" />
      ) : overdue ? (
        <StatusTag word="Overdue">Overdue, was due {formatDeadline(a.dueAt!)}</StatusTag>
      ) : (
        <span className="text-muted-foreground">{a.dueAt ? `Due ${formatDeadline(a.dueAt)}` : "No due date"}</span>
      )}
    </div>
  );
}
