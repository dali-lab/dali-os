// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { CourseHub, type HubData } from "../CourseHub";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = (id: string, sequence: number, startIso: string, title: string, journeyModuleIds: string[]) => ({
  id,
  sequence,
  title,
  datetime: new Date(startIso),
  endsAt: new Date(new Date(startIso).getTime() + 90 * 60_000),
  location: "Sudikoff 007",
  notes: null,
  recordingUrl: null,
  checkInOpen: false,
  myAttendance: null,
  journeyModuleIds,
});

const hub = (): HubData =>
  ({
    journey: {
      id: "j1",
      href: "/journeys/design/j1",
      title: "Product design",
      done: 1,
      total: 2,
      started: true,
      modules: [
        { id: "m1", title: "Plan this story", href: "/journeys/design/j1/m1", done: false },
        { id: "m2", title: "Sketch it", href: "/journeys/design/j1/m2", done: true },
      ],
    },
    offering: { id: "off1", title: "Design", descriptionHtml: "" },
    instructors: [],
    classmates: [],
    announcements: [],
    sessions: [
      session("s1", 1, "2027-01-13T23:30:00Z", "Kickoff", ["m1", "m2"]),
      session("s2", 2, "2027-01-20T23:30:00Z", "Critique", []),
    ],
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
  }) as HubData;

let container: HTMLDivElement;
let root: Root;

async function mount(data: HubData, basePath = "/education/off1", entry = "/?tab=sessions") {
  const Stub = createRoutesStub([
    { path: "/", Component: () => <CourseHub data={data} basePath={basePath} />, loader: () => null },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        ToastProvider,
        null,
        createElement(DialogProvider, null, createElement(Stub, { initialEntries: [entry] })),
      ),
    ),
  );
  await act(async () => {});
}

const buttons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>("button"));
const click = (el: Element | undefined | null) => act(async () => (el as HTMLElement).click());
const links = () => Array.from(document.body.querySelectorAll<HTMLAnchorElement>("a"));
const sessionItem = (title: string) =>
  Array.from(document.body.querySelectorAll("li")).find((li) => li.textContent?.includes(title));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-05T15:00:00Z"));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("CourseHub sessions", () => {
  it("lists each session's journey modules with a link to start or review each", async () => {
    await mount(hub());
    const kickoff = sessionItem("1. Kickoff")!;
    expect(kickoff.textContent).toContain("Plan this story");
    expect(kickoff.textContent).not.toContain("Journey:");
    const moduleLinks = Array.from(kickoff.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    expect(moduleLinks).toEqual([
      ["Start module", "/journeys/design/j1/m1"],
      ["Review module", "/journeys/design/j1/m2"],
    ]);
    expect(kickoff.querySelector('[aria-label="Finished"]')).toBeTruthy();
    expect(sessionItem("2. Critique")!.textContent).not.toContain("Plan this story");
  });

  it("leaves journey modules off the portal hub", async () => {
    await mount(hub(), "/portal/education/off1");
    expect(document.body.textContent).toContain("1. Kickoff");
    expect(document.body.textContent).not.toContain("Plan this story");
    expect(links().some((a) => a.textContent === "Start module")).toBe(false);
  });

  it("shows sessions on a read-only month calendar", async () => {
    await mount(hub());
    await click(buttons().find((b) => b.textContent === "Month"));
    expect(document.body.textContent).toContain("January 2027");
    expect(document.body.querySelector('[aria-label^="Add a session"]')).toBeNull();
    expect(buttons().some((b) => b.textContent?.startsWith("1. Kickoff"))).toBe(true);
  });

  it("opens the calendar layout named in the link", async () => {
    await mount(hub(), "/education/off1", "/?tab=sessions&layout=month");
    expect(document.body.textContent).toContain("January 2027");
    expect(buttons().find((b) => b.textContent === "Month")?.getAttribute("aria-checked")).toBe("true");
  });

  it("opens a session from the calendar with its journey modules", async () => {
    await mount(hub());
    await click(buttons().find((b) => b.textContent === "Month"));
    await click(buttons().find((b) => b.textContent?.startsWith("1. Kickoff")));
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Wed, Jan 13");
    expect(Array.from(dialog.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Start module", "Review module"]);
  });

  it("moves between weeks in the week view", async () => {
    await mount(hub());
    await click(buttons().find((b) => b.textContent === "Week"));
    await click(document.body.querySelector('[aria-label="Next week"]'));
    expect(buttons().some((b) => b.textContent?.startsWith("2. Critique"))).toBe(true);
  });
});
