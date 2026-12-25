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
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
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

let container: HTMLDivElement;
let root: Root;

async function mount(data: HubData, basePath = "/education/off1", journeysOn = false, tab = "sessions") {
  const Stub = createRoutesStub([
    { path: "/", Component: () => <CourseHub course={course} data={data} basePath={basePath} />, loader: () => null },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        ToastProvider,
        null,
        createElement(FeatureFlagsProvider, {
          flags: { "onboarding-journeys": journeysOn },
          children: createElement(DialogProvider, null, createElement(Stub, { initialEntries: [`/?tab=${tab}`] })),
        }),
      ),
    ),
  );
  await act(async () => {});
}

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
    const kickoff = sessionItem("Kickoff")!;
    expect(kickoff.textContent).toContain("Plan this story");
    expect(kickoff.textContent).not.toContain("Journey:");
    const moduleLinks = Array.from(kickoff.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    expect(moduleLinks).toEqual([
      ["Start module", "/journeys/design/j1/m1"],
      ["Review module", "/journeys/design/j1/m2"],
    ]);
    expect(kickoff.querySelector('[aria-label="Finished"]')).toBeTruthy();
    expect(sessionItem("Critique")!.textContent).not.toContain("Plan this story");
  });

  it("links a portal student's session modules to the portal journey", async () => {
    await mount(hub(), "/portal/education/off1", true);
    const moduleLinks = Array.from(sessionItem("Kickoff")!.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(moduleLinks).toEqual(["/portal/education/off1/journey/m1", "/portal/education/off1/journey/m2"]);
  });

  it("shows the journey card on the portal overview, linked inside the portal", async () => {
    await mount(hub(), "/portal/education/off1", true, "overview");
    expect(document.body.textContent).toContain("Product design");
    expect(links().find((a) => a.textContent === "Continue")?.getAttribute("href")).toBe("/portal/education/off1/journey");
  });

  it("keeps the member journey card on member links", async () => {
    await mount(hub(), "/education/off1", false, "overview");
    expect(links().find((a) => a.textContent === "Continue")?.getAttribute("href")).toBe("/journeys/design/j1");
  });

  it("leaves the journey off the portal course while journeys are off", async () => {
    await mount(hub(), "/portal/education/off1", false, "overview");
    expect(links().some((a) => a.textContent === "Continue")).toBe(false);
    act(() => root.unmount());
    container.remove();

    await mount(hub(), "/portal/education/off1");
    expect(document.body.textContent).toContain("Kickoff");
    expect(document.body.textContent).not.toContain("Plan this story");
    expect(links().some((a) => a.textContent === "Start module")).toBe(false);
  });

  it("shows sessions as one list with Eastern times, and no month or week view", async () => {
    await mount(hub());
    expect(sessionItem("Kickoff")!.textContent).toMatch(/Wed, Jan 13, 6:30.* ET/);
    expect(document.body.textContent).not.toMatch(/Month|Week/);
  });
});
