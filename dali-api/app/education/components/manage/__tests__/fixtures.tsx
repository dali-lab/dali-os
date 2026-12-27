import { act } from "react";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import type { CourseHeaderData } from "~/education/lib/offering-page.server";
import { renderDom } from "~/test-utils/render";

export const NOW = new Date("2027-01-15T15:00:00Z");

export const session = (sequence: number, start: string, over: Record<string, unknown> = {}) => ({
  id: `s${sequence}`,
  sequence,
  title: null as string | null,
  datetime: new Date(start),
  endsAt: new Date(new Date(start).getTime() + 90 * 60_000),
  location: "Sudikoff 007" as string | null,
  notes: null,
  recordingUrl: null,
  journeyModuleIds: [] as string[],
  ...over,
});

const offering = {
  id: "off1",
  type: "Miniseries",
  title: "Designing with data",
  status: "Published",
  iconEmoji: null,
  coverSrc: null,
  coverImageUrl: null,
  capacity: 20,
  approvedCount: 2,
  requiresReview: true,
  completionThreshold: 0.8,
  completionMinSessions: null,
  registrationOpensAt: new Date("2026-12-01T15:00:00Z"),
  registrationClosesAt: new Date("2027-01-10T04:59:00Z"),
  closedOutAt: null,
  startsAt: new Date("2027-01-13T23:30:00Z"),
  endsAt: new Date("2027-01-28T01:00:00Z"),
  sessions: [session(1, "2027-01-13T23:30:00Z", { title: "Kickoff" }), session(2, "2027-01-20T23:30:00Z"), session(3, "2027-01-27T23:30:00Z")],
  instructors: [{ userId: "i1", name: "Ada Lovelace", photoUrl: null }],
  photos: [],
  applicationFormId: "form1",
  descriptionDocId: null,
};

export function courseData(over: Record<string, unknown> = {}, offeringOver: Record<string, unknown> = {}): ManageOfferingData {
  return {
    offering: { ...offering, ...offeringOver },
    descriptionHtml: "",
    questionCount: 4,
    applications: [],
    attendanceMatrix: { students: [], sessions: (offeringOver.sessions ?? offering.sessions) as unknown[] },
    roster: null,
    sessionCheckIn: null,
    assignmentsForPerformance: [],
    performanceByApp: {},
    completionByApp: {},
    announcements: [],
    threads: [],
    materials: [],
    workspaceDocs: [],
    offeringFiles: [],
    favoritePageIds: [],
    assignments: [],
    journey: null,
    journeyActivity: null,
    pairableJourneys: [],
    repeatTerms: [],
    emsBookings: {},
    emsReminders: [],
    externalInstructors: [],
    instructorCandidates: [],
    memberInstructorIds: [],
    educationEmails: {},
    certificateTemplates: [],
    certificateBinding: null,
    feedbackBindings: [],
    bindableForms: [],
    sessionFeedback: null,
    exitFeedback: null,
    feedbackSessionId: null,
    closeOutPreview: null,
    collabToken: null,
    currentUserId: "me",
    userName: "Me",
    isCore: false,
    ...over,
  } as unknown as ManageOfferingData;
}

export const header = (data: ManageOfferingData) => ({ ...data.offering, certificate: null, sessionsForCertificate: null }) as unknown as CourseHeaderData;

export const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

export async function mountCourse(ui: React.ReactNode, { url = "/", reply = { ok: true } as unknown } = {}) {
  const posts: Record<string, FormDataEntryValue>[] = [];
  const Stub = createRoutesStub([
    {
      path: "*",
      Component: () => <>{ui}</>,
      loader: () => null,
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()));
        return typeof reply === "function" ? reply(posts.at(-1)) : reply;
      },
    },
  ]);
  renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={[url]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
  return posts;
}

export const text = () => document.body.textContent ?? "";
export const find = <T extends HTMLElement = HTMLElement>(selector: string, label: string | RegExp) =>
  Array.from(document.body.querySelectorAll<T>(selector)).find((el) => {
    const t = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
    return typeof label === "string" ? t === label : label.test(t);
  });
export const press = async (el: Element | null | undefined) => {
  if (!el) throw new Error("nothing to press");
  await act(async () => (el as HTMLElement).click());
  await settle();
};
export const button = (label: string | RegExp) => find<HTMLButtonElement>("button", label);
export const answer = (label: string) => {
  const dialog = Array.from(document.body.querySelectorAll('[role="dialog"], [role="alertdialog"]')).at(-1)!;
  return press(Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.trim() === label));
};
