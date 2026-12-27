// The offering studio's lifecycle and setup model. Client-safe: no Prisma.

import { issuesCertificates, type OfferingType } from "./offering-type";

export const OFFERING_STAGES = ["Draft", "Open for sign-up", "Running", "Ended", "Closed out"] as const;
export type OfferingStage = (typeof OFFERING_STAGES)[number];

type StageInput = {
  status: string;
  closedOutAt: string | Date | null;
  registrationClosesAt: string | Date;
  endsAt: string | Date | null;
};

export function offeringStage(o: StageInput, now: Date = new Date()): OfferingStage {
  if (o.closedOutAt) return "Closed out";
  if (o.status !== "Published") return "Draft";
  if (now.getTime() < new Date(o.registrationClosesAt).getTime()) return "Open for sign-up";
  if (o.endsAt && now.getTime() > new Date(o.endsAt).getTime()) return "Ended";
  return "Running";
}

/** What people read as the course's status: the stage, except that a published course can still be waiting for sign-up to open and one can be archived without closing out. */
export function courseStatusWord(
  o: StageInput & { registrationOpensAt?: string | Date | null },
  now: Date = new Date(),
): OfferingStage | "Not open" | "Archived" {
  if (o.status === "Archived" && !o.closedOutAt) return "Archived";
  const stage = offeringStage(o, now);
  if (stage === "Open for sign-up" && o.registrationOpensAt && new Date(o.registrationOpensAt) > now) return "Not open";
  return stage;
}

export const COURSE_TAB_LABELS = {
  overview: "Overview",
  sessions: "Sessions",
  discussions: "Discussions",
  people: "People",
  curriculum: "Curriculum",
  applications: "Applications",
  "wrap-up": "Wrap up",
  settings: "Settings",
} as const;
export type CourseTab = keyof typeof COURSE_TAB_LABELS;

export const STUDENT_TABS = ["overview", "sessions", "discussions", "people"] as const satisfies readonly CourseTab[];

const LEGACY_TABS: Record<string, { tab: CourseTab; view?: string; status?: string }> = {
  details: { tab: "overview" },
  timeline: { tab: "sessions" },
  roster: { tab: "sessions", view: "attendance" },
  attendance: { tab: "sessions", view: "attendance" },
  journey: { tab: "sessions", view: "attendance" },
  announcements: { tab: "discussions" },
  discussion: { tab: "discussions" },
  materials: { tab: "curriculum" },
  assignments: { tab: "curriculum" },
  waitlist: { tab: "applications", status: "Waitlisted" },
  feedback: { tab: "wrap-up" },
  closeout: { tab: "wrap-up" },
  registration: { tab: "settings" },
  certificate: { tab: "settings" },
};

/** The open tab for a manager, or for a student, who has only the first four. */
export function resolveCourseTab(raw: string | null, audience: "manager" | "student" = "manager"): CourseTab {
  const tab = raw === null ? "overview" : Object.hasOwn(COURSE_TAB_LABELS, raw) ? (raw as CourseTab) : (LEGACY_TABS[raw]?.tab ?? "overview");
  if (audience === "student" && !(STUDENT_TABS as readonly string[]).includes(tab)) return "overview";
  return tab;
}

const HOLDS_A_PLACE = new Set(["Submitted", "Approved", "Waitlisted"]);

/** Whether someone's own sign-up is live, so the course page is theirs before it is a page to run. */
export const holdsAPlace = (status: string | null | undefined) => HOLDS_A_PLACE.has(status ?? "");

/** The instructor view, for someone who may also be taking the course. */
export function manageCoursePath(offeringId: string, search = ""): string {
  return `/education/${offeringId}?as=manage${search && `&${search.slice(1)}`}`;
}

/** An address only the instructor view can answer: asked for by name, or one of its own tabs. */
export function asksForManage(params: URLSearchParams): boolean {
  if (params.get("as") === "manage" || params.has("view")) return true;
  return !(STUDENT_TABS as readonly string[]).includes(resolveCourseTab(params.get("tab")));
}

/** The query string of an old hub or manage address, in the course page's own words. */
export function courseSearch(search: string): string {
  const params = new URLSearchParams(search);
  const old = LEGACY_TABS[params.get("tab") ?? ""];
  if (old) {
    params.set("tab", old.tab);
    if (old.view) params.set("view", old.view);
    if (old.status) params.set("status", old.status);
  }
  if (params.get("tab") === "overview") params.delete("tab");
  const next = params.toString();
  return next ? `?${next}` : "";
}

export interface SetupItem {
  key: string;
  label: string;
  detail: string;
  done: boolean;
  /** Sign-up can't open without it. */
  required?: boolean;
  action: string;
}

export function setupChecklist(input: {
  hasDescription: boolean;
  sessionsSummary: string | null;
  hasInstructors: boolean;
  /** Null while the form is being set up. */
  questionCount: number | null;
  requiresReview: boolean;
  signUpCloses: string | null;
}): SetupItem[] {
  return [
    {
      key: "description",
      label: "Write about the course",
      detail: "Shows on the course page",
      done: input.hasDescription,
      action: "Write",
    },
    {
      key: "sessions",
      label: "Add sessions",
      detail: input.sessionsSummary ?? "You need at least one before anyone can sign up",
      done: input.sessionsSummary !== null,
      required: true,
      action: "Add sessions",
    },
    ...(input.hasInstructors
      ? []
      : [
          {
            key: "instructors",
            label: "Add an instructor",
            detail: "Who teaches and runs this course",
            done: false,
            required: true,
            action: "Add",
          },
        ]),
    {
      key: "form",
      label: "Write the application form",
      detail:
        input.questionCount === null
          ? "The form is still being set up"
          : `${input.questionCount} ${input.questionCount === 1 ? "question" : "questions"}`,
      done: input.questionCount !== null,
      required: input.requiresReview,
      action: "Open form",
    },
    {
      key: "closes",
      label: "Set when sign-up closes",
      detail: input.signUpCloses ?? "Nobody can sign up until this is in the future",
      done: input.signUpCloses !== null,
      action: "Set a date",
    },
  ];
}

/** What closing out and reopening do. `runsUntil` is null when no end date is known. */
export function closeOutCopy(o: { type: OfferingType; hasEnded: boolean; runsUntil: string | null }) {
  const certificates = issuesCertificates(o.type);
  const noun = o.type === "Workshop" ? "workshop" : "course";
  const unfinished = o.runsUntil ? `This ${noun} runs until ${o.runsUntil}.` : `This ${noun} isn't finished.`;
  const archives = `The ${noun} is archived and its instructors get CE credit.`;
  const sends = `Everyone who attended enough gets a certificate by email. ${archives}`;
  return {
    summary: certificates
      ? "Sends a certificate to every student who attended enough, gives the instructors CE credit, then archives the course."
      : `Archives the ${noun} and gives its instructors CE credit.`,
    confirm: {
      title: o.hasEnded ? `Close out this ${noun}?` : "Close out before it's finished?",
      description: o.hasEnded
        ? certificates
          ? sends
          : archives
        : `${unfinished} ${certificates ? `Only people who have already attended enough get a certificate. ${archives}` : archives} You can reopen it.`,
      confirmLabel: o.hasEnded ? "Close out" : "Close out anyway",
    },
    reopen: {
      title: `Reopen this ${noun}?`,
      description: `It goes back to being an active ${noun}, and you can close it out again later.${certificates ? " Certificates people already have stay valid." : ""}`,
      confirmLabel: "Reopen",
    },
  };
}

export function unpublishConfirm(type: OfferingType) {
  const noun = type === "Workshop" ? "workshop" : "course";
  return {
    title: `Unpublish this ${noun}?`,
    description: `It leaves Offerings and nobody new can sign up. Any calendar invites for upcoming sessions are cancelled. Anyone already enrolled keeps their place, and you can open sign-up again.`,
    confirmLabel: "Unpublish",
  };
}

/** Required items still missing. Sign-up opens only at zero. */
export function setupItemsLeft(items: SetupItem[]): number {
  return items.filter((i) => i.required && !i.done).length;
}

export type TeachingAction = { label: string; search: string };

/** The one thing an offering needs from its instructor right now, or null when nothing does. */
export function teachingNextAction(o: {
  stage: OfferingStage;
  setupLeft: number;
  pendingCount: number;
  unmarkedPastSession: { id: string; sequence: number } | null;
}): TeachingAction | null {
  const review: TeachingAction = {
    label: `Review ${o.pendingCount} application${o.pendingCount === 1 ? "" : "s"}`,
    search: "?tab=applications",
  };
  switch (o.stage) {
    case "Draft":
      return o.setupLeft > 0
        ? { label: `Finish setup, ${o.setupLeft} left`, search: "" }
        : { label: "Ready to open sign-up", search: "" };
    case "Open for sign-up":
      return o.pendingCount > 0 ? review : null;
    case "Running":
      if (o.unmarkedPastSession !== null) {
        const { id, sequence } = o.unmarkedPastSession;
        return { label: `Mark attendance, Session ${sequence}`, search: `?tab=sessions&view=attendance&session=${id}` };
      }
      return o.pendingCount > 0 ? review : null;
    case "Ended":
      return { label: "Close out", search: "?tab=wrap-up" };
    case "Closed out":
      return null;
  }
}

export const startCourseConfirm = {
  title: "Close sign-up and start the course?",
  description:
    "Sign-up closes now, so nobody else can apply and the waitlist stops moving up on its own. You can still accept people yourself, or set a later closing date in Settings.",
  confirmLabel: "Start",
};
