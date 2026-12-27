// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({
  PresenceProvider: ({ children }: { children: React.ReactNode }) => children,
}));

import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { CoursePeople, CourseHub, type HubData } from "../CourseHub";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hub = (over: Partial<HubData> = {}): HubData =>
  ({
    journey: null,
    offering: { id: "off1", title: "Design", descriptionHtml: "" },
    instructors: [],
    classmates: [],
    announcements: [],
    sessions: [],
    materials: [],
    workspaceDocs: [],
    files: [],
    assignments: [],
    threads: [],
    myFeedback: null,
    myCertificateId: null,
    currentUserId: "u1",
    currentUserName: "Ada",
    isManager: false,
    ...over,
  }) as HubData;

const course = {
  id: "off1",
  title: "Design",
  type: "Miniseries",
  status: "Published",
  iconEmoji: null,
  coverSrc: null,
  capacity: 20,
  approvedCount: 2,
  closedOutAt: null,
  registrationOpensAt: new Date("2026-12-01T15:00:00Z"),
  registrationClosesAt: new Date("2027-01-10T04:59:00Z"),
  endsAt: null,
  sessions: [],
  certificate: null,
  sessionsForCertificate: null,
} as unknown as Parameters<typeof CourseHub>[0]["course"];

let container: HTMLDivElement | null = null;
let root: Root | null = null;

async function mount(data: HubData, entry: string, action?: () => Promise<unknown>, courseOver: Partial<typeof course> = {}, preview = false) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <CourseHub course={{ ...course, ...courseOver }} data={data} basePath="/portal/education/off1" preview={preview} />,
      loader: () => null,
      action,
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  const r = createRoot(container);
  root = r;
  await act(async () =>
    r.render(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: [entry] }))),
    ),
  );
  await act(async () => {});
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
});

const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === label);

describe("CourseHub for a student", () => {
  it("shows Overview instead of a blank page for an unknown tab", async () => {
    await mount(hub(), "/?tab=assignments");
    expect(text()).toContain("About this course");
  });

  it("shows an empty state on Sessions when nothing is scheduled", async () => {
    await mount(hub(), "/?tab=sessions");
    expect(text()).toContain("Nothing scheduled yet");
    expect(document.body.querySelector("[data-empty-state-art]")).not.toBeNull();
  });

  it("shows attendance as a pill and a graded assignment with no score as Graded", async () => {
    await mount(
      hub({
        sessions: [
          {
            id: "s1",
            sequence: 1,
            title: "Kickoff",
            datetime: new Date("2026-01-13T23:30:00Z"),
            endsAt: new Date("2026-01-14T00:30:00Z"),
            location: null,
            notes: null,
            recordingUrl: "https://rec",
            checkInOpen: false,
            myAttendance: "Present",
          },
        ],
        assignments: [
          {
            id: "a1",
            title: "Reflection",
            dueAt: null,
            points: null,
            sessionSequence: 1,
            mySubmittedAt: new Date("2026-01-14T00:00:00Z"),
            myGrade: null,
            myScore: null,
            graded: true,
          },
        ],
      }),
      "/?tab=sessions",
    );
    expect(text()).toContain("Present");
    expect(text()).toContain("Graded");
    expect(text()).not.toContain("▶");
    expect(document.body.querySelector('a[href="https://rec"]')?.textContent).toBe("Recording");
  });

  it("counts attendance the way the server does, so excused sessions count", async () => {
    const session = (id: string, myAttendance: "Present" | "Excused") => ({
      id,
      sequence: id === "s1" ? 1 : 2,
      title: null,
      datetime: new Date("2026-01-13T23:30:00Z"),
      endsAt: new Date("2026-01-14T00:30:00Z"),
      location: null,
      notes: null,
      recordingUrl: null,
      checkInOpen: false,
      myAttendance,
    });
    await mount(
      hub({
        sessions: [session("s1", "Present"), session("s2", "Excused")],
        myAttendance: { attended: 2, held: 2, unmarked: 0, total: 2 },
      }),
      "/",
    );
    expect(text()).toContain("2 of 2");
  });

  it("flags a graded assignment that was resubmitted as awaiting regrade", async () => {
    await mount(
      hub({
        assignments: [
          {
            id: "a1",
            title: "Reflection",
            dueAt: null,
            points: 10,
            sessionSequence: null,
            mySubmittedAt: new Date("2026-01-15T00:00:00Z"),
            myGrade: null,
            myScore: 8,
            graded: true,
            needsRegrade: true,
          },
        ],
        sessions: [
          {
            id: "s1",
            sequence: 1,
            title: null,
            datetime: new Date("2026-01-13T23:30:00Z"),
            endsAt: new Date("2026-01-14T00:30:00Z"),
            location: null,
            notes: null,
            recordingUrl: null,
            checkInOpen: false,
            myAttendance: null,
          },
        ],
      }),
      "/?tab=sessions",
    );
    expect(text()).toContain("8/10");
    expect(text()).toContain("Resubmitted, awaiting regrade");
  });

  it("shows the certificate line without an emoji or an em dash", async () => {
    await mount(hub({ myCertificateId: "c1" }), "/");
    expect(text()).toContain("You completed this course. Your certificate is ready.");
    expect(text()).not.toContain("🎓");
  });

  it("disables Post while posting and shows the server's error", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const action = vi.fn(async () => {
      await gate;
      return Response.json({ error: "Post can't be empty" }, { status: 400 });
    });
    await mount(hub(), "/?tab=discussions", action);
    const textarea = document.body.querySelector("textarea")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(textarea, "Hello");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Post")!.click());
    expect(button("Post")?.disabled).toBe(true);
    await act(async () => release());
    await act(async () => {});
    expect(action).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Post can't be empty");
    expect(button("Post")?.disabled).toBe(false);
  });

  it("confirms before deleting a post", async () => {
    const action = vi.fn(async () => ({ ok: true }));
    await mount(
      hub({
        threads: [
          { id: "p1", body: "Hi", createdAt: new Date(), authorId: "u1", authorName: "Ada", isInstructor: true, replies: [] },
        ],
      }),
      "/?tab=discussions",
      action,
    );
    expect(text()).toContain("Instructor");
    await act(async () => button("Delete")!.click());
    expect(action).not.toHaveBeenCalled();
    const confirm = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')).find(
      (b) => b.textContent === "Delete",
    )!;
    await act(async () => confirm.click());
    await act(async () => {});
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("shows only real announcements under Announcements, with their replies, read-only", async () => {
    const author = { firstName: "Grace", lastName: "Hopper" };
    await mount(
      hub({
        announcements: [
          {
            id: "an1",
            kind: "Announcement",
            body: "Bring laptops",
            sentAt: new Date(),
            authorId: "ins",
            author,
            replies: [{ id: "r1", body: "Will do", sentAt: new Date(), authorId: "u2", author: { firstName: "Bo", lastName: "Li" } }],
          },
          { id: "m1", kind: "Message", body: "Old chat", sentAt: new Date(), authorId: "ins", author, replies: [] },
        ] as HubData["announcements"],
      }),
      "/?tab=discussions",
    );
    const sections = Array.from(document.body.querySelectorAll("section"));
    const announcements = sections.find((s) => s.querySelector("h2")?.textContent === "Announcements")!;
    expect(announcements.textContent).toContain("Bring laptops");
    expect(announcements.textContent).toContain("Will do");
    expect(announcements.textContent).not.toContain("Old chat");
    expect(announcements.querySelector("button")).toBeNull();
    const earlier = sections.find((s) => s.querySelector("h2")?.textContent === "Earlier posts")!;
    expect(earlier.textContent).toContain("Old chat");
    expect(sections.some((s) => s.querySelector("h2")?.textContent === "Discussion")).toBe(true);
  });

  it("leaves the Announcements section out when there are none", async () => {
    await mount(hub(), "/?tab=discussions");
    expect(text()).not.toContain("Announcements");
    expect(text()).toContain("No posts yet. Start the discussion above.");
  });

  const attended = { myAttendance: { attended: 1, held: 2, unmarked: 0, total: 5 } };
  it("says how many more sessions earn the certificate, or that it can't be reached", async () => {
    await mount(hub(attended), "/", undefined, { sessionsForCertificate: 4 });
    expect(text()).toContain("1 of 2 so far");
    expect(text()).toContain("Attend 3 more");
    act(() => root!.unmount());
    container!.remove();
    await mount(hub(attended), "/", undefined, { sessionsForCertificate: 5 });
    expect(text()).toContain("Not enough sessions left");
  });

  it("doesn't count a session nobody has marked yet as missed", async () => {
    await mount(hub({ myAttendance: { attended: 0, held: 1, unmarked: 1, total: 4 } }), "/", undefined, { sessionsForCertificate: 4 });
    expect(text()).toContain("Attend 4 more");
    act(() => root!.unmount());
    container!.remove();
    await mount(hub({ myAttendance: { attended: 0, held: 1, unmarked: 0, total: 4 } }), "/", undefined, { sessionsForCertificate: 4 });
    expect(text()).toContain("Not enough sessions left");
  });

  it("keeps what someone types while their post is being sent, and empties the box otherwise", async () => {
    let finish!: () => void;
    const action = () => new Promise((r) => (finish = () => r({ ok: true })));
    await mount(hub(), "/?tab=discussions", action);
    const box = () => document.body.querySelector<HTMLTextAreaElement>('textarea[name="body"]')!;
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), value);
        box().dispatchEvent(new Event("input", { bubbles: true }));
      });
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await type("First");
    await act(async () => button("Post")!.click());
    await type("First, and more");
    finish();
    await settle();
    expect(box().value).toBe("First, and more");
    await act(async () => button("Post")!.click());
    finish();
    await settle();
    expect(box().value).toBe("");
  });

  it("keeps a reply open with what was typed while it was being sent, and closes it otherwise", async () => {
    let finish!: () => void;
    const action = () => new Promise((r) => (finish = () => r({ ok: true })));
    const thread = { id: "p1", body: "Hi", authorId: "u2", authorName: "Grace", createdAt: "2026-11-01T12:00:00Z", isInstructor: false, replies: [] };
    await mount(hub({ threads: [thread] }), "/?tab=discussions", action);
    const box = () => document.body.querySelector<HTMLTextAreaElement>('textarea[placeholder="Write a reply…"]')!;
    const send = () => act(async () => box().closest("form")!.requestSubmit());
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), value);
        box().dispatchEvent(new Event("input", { bubbles: true }));
      });
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await act(async () => button("Reply")!.click());
    await type("First");
    await send();
    await type("First, and more");
    finish();
    await settle();
    expect(box().value).toBe("First, and more");
    await send();
    finish();
    await settle();
    expect(box()).toBeNull();
    await act(async () => button("Reply")!.click());
    expect(box().value).toBe("");
  });

  it("shows a course's emoji whole when its title starts with one", async () => {
    await mount(hub(), "/", undefined, { title: "🚀 Launch" });
    expect(Array.from(document.body.querySelectorAll("header span")).some((el) => el.textContent === "🚀")).toBe(true);
  });

  it("shows a previewing instructor no progress and no Withdraw, and keeps the preview from tab to tab", async () => {
    await mount(hub(attended), "/?as=student", undefined, {}, true);
    expect(text()).toContain("Each student sees their own attendance");
    expect(button("Withdraw")).toBeUndefined();
    const tabs = Array.from(document.body.querySelectorAll("nav a, [role='tablist'] a")).map((a) => a.getAttribute("href"));
    expect(tabs).toContain("/portal/education/off1?as=student&tab=sessions");
  });

  it("only has the four tabs a student can use", async () => {
    await mount(hub(), "/?tab=settings");
    expect(text()).toContain("About this course");
    expect(text()).not.toMatch(/Curriculum|Applications|Wrap up|Settings/);
  });

  it("says there are no students when only an instructor is listed", async () => {
    const root = createRoot((container = document.body.appendChild(document.createElement("div"))));
    act(() => root.render(<CoursePeople instructors={[{ id: "i1", name: "Ada Park", photoUrl: null }]} classmates={[]} />));
    expect(container.textContent).toContain("Ada Park");
    expect(container.textContent).toContain("No students yet.");
    act(() => root.unmount());
  });
});
