// The offering studio's lifecycle and setup model. Client-safe: no Prisma.

export const OFFERING_STAGES = ["Draft", "Registration open", "Running", "Ended", "Closed out"] as const;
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
  if (now.getTime() < new Date(o.registrationClosesAt).getTime()) return "Registration open";
  if (o.endsAt && now.getTime() > new Date(o.endsAt).getTime()) return "Ended";
  return "Running";
}

export type StudioSection =
  | "overview"
  | "sessions"
  | "curriculum"
  | "registration"
  | "certificate"
  | "applications"
  | "waitlist"
  | "attendance"
  | "journey"
  | "discussion"
  | "feedback"
  | "closeout";

export const STUDIO_GROUPS: { label: string; items: { key: StudioSection; label: string }[] }[] = [
  {
    label: "Setup",
    items: [
      { key: "overview", label: "Overview" },
      { key: "sessions", label: "Sessions" },
      { key: "curriculum", label: "Curriculum" },
      { key: "registration", label: "Registration" },
      { key: "certificate", label: "Certificate" },
    ],
  },
  {
    label: "Enrollment",
    items: [
      { key: "applications", label: "Applications" },
      { key: "waitlist", label: "Waitlist" },
    ],
  },
  {
    label: "Run",
    items: [
      { key: "attendance", label: "Attendance" },
      { key: "journey", label: "Journey progress" },
      { key: "discussion", label: "Discussion" },
    ],
  },
  {
    label: "Wrap up",
    items: [
      { key: "feedback", label: "Feedback" },
      { key: "closeout", label: "Close out" },
    ],
  },
];

const SECTION_KEYS = new Set<string>(STUDIO_GROUPS.flatMap((g) => g.items.map((i) => i.key)));

// Old flat-tab deep links keep landing somewhere sensible.
const LEGACY_TABS: Record<string, StudioSection> = {
  details: "overview",
  roster: "attendance",
  announcements: "discussion",
  materials: "curriculum",
  assignments: "curriculum",
};

export function resolveStudioSection(tab: string | null): StudioSection {
  if (tab && SECTION_KEYS.has(tab)) return tab as StudioSection;
  if (tab && LEGACY_TABS[tab]) return LEGACY_TABS[tab];
  return "overview";
}

export interface SetupItem {
  key: string;
  label: string;
  detail: string;
  done: boolean;
  optional?: boolean;
  to: StudioSection;
}

export function setupChecklist(input: {
  sessionCount: number;
  sessionsSummary: string;
  instructorNames: string[];
  registrationSummary: string;
  hasApplicationForm: boolean;
  requiresReview: boolean;
  journeyTitle: string | null;
  journeyModuleCount: number | null;
  certificateSummary: string;
}): SetupItem[] {
  return [
    {
      key: "description",
      label: "Description",
      detail: "What learners read before applying.",
      done: true,
      to: "overview",
    },
    {
      key: "sessions",
      label: "Sessions",
      detail: input.sessionCount > 0 ? input.sessionsSummary : "Add at least one session. Course dates follow them.",
      done: input.sessionCount > 0,
      to: "sessions",
    },
    {
      key: "instructors",
      label: "Instructors",
      detail: input.instructorNames.length > 0 ? input.instructorNames.join(", ") : "Who teaches and manages this course.",
      done: input.instructorNames.length > 0,
      to: "overview",
    },
    {
      key: "registration",
      label: "Registration window",
      detail: input.registrationSummary,
      done: true,
      to: "registration",
    },
    {
      key: "form",
      label: "Application form",
      detail: input.hasApplicationForm
        ? "Copied from the template. Check the questions fit."
        : "The form is still being set up.",
      done: input.hasApplicationForm,
      optional: !input.requiresReview,
      to: "registration",
    },
    {
      key: "journey",
      label: "Journey",
      detail: input.journeyTitle
        ? `${input.journeyTitle}${input.journeyModuleCount != null ? ` · ${input.journeyModuleCount} modules` : ""}`
        : "Optional. A self-paced curriculum learners follow between sessions.",
      done: input.journeyTitle !== null,
      optional: true,
      to: "curriculum",
    },
    {
      key: "certificate",
      label: "Certificate",
      detail: input.certificateSummary,
      done: true,
      optional: true,
      to: "certificate",
    },
  ];
}

/** Required items still missing; publishing is gated on this reaching zero. */
export function setupItemsLeft(items: SetupItem[]): number {
  return items.filter((i) => !i.done && !i.optional).length;
}

export type TeachingAction = { label: string; section: StudioSection; urgent?: boolean };

/** The one thing an offering needs from its instructor right now, or null when nothing does. */
export function teachingNextAction(o: {
  stage: OfferingStage;
  setupLeft: number;
  pendingCount: number;
  unmarkedPastSession: number | null;
}): TeachingAction | null {
  const review: TeachingAction = {
    label: `Review ${o.pendingCount} application${o.pendingCount === 1 ? "" : "s"}`,
    section: "applications",
    urgent: true,
  };
  switch (o.stage) {
    case "Draft":
      return o.setupLeft > 0
        ? { label: `Finish setup · ${o.setupLeft} left`, section: "overview" }
        : { label: "Ready to publish", section: "overview" };
    case "Registration open":
      return o.pendingCount > 0 ? review : null;
    case "Running":
      if (o.unmarkedPastSession != null) {
        return { label: `Mark attendance · Session ${o.unmarkedPastSession}`, section: "attendance", urgent: true };
      }
      return o.pendingCount > 0 ? { ...review, urgent: false } : null;
    case "Ended":
      return { label: "Close out", section: "closeout" };
    case "Closed out":
      return null;
  }
}
