import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useConfirmSubmit: () => () => undefined }));

import { CourseHub, type HubData } from "../CourseHub";

const past = new Date(Date.now() - 86_400_000).toISOString();

const hub = (over: Partial<HubData> = {}): HubData => ({
  journey: null,
  offering: { id: "o1", title: "Intro", descriptionHtml: "<p>About</p>" },
  instructors: [{ id: "i1", name: "Grace Hopper", photoUrl: null }],
  classmates: [{ id: "s1", name: "Alan Turing", photoUrl: null, isMe: false }],
  announcements: [],
  sessions: [
    {
      id: "se1",
      sequence: 1,
      title: "Kickoff",
      datetime: past,
      endsAt: null,
      location: null,
      notes: null,
      recordingUrl: null,
      checkInOpen: true,
      myAttendance: null,
    },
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
  ...over,
});

const render = (data: HubData, tab: string) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [`/education/o1/hub?tab=${tab}`] },
      createElement(CourseHub, { data, basePath: "/education/o1" }),
    ),
  );

describe("CourseHub for a lab member viewer", () => {
  const viewer = hub({ viewer: true, classmates: [] });

  it("says the course is read-only", () => {
    expect(render(viewer, "overview")).toContain("viewing this course as a lab member");
    expect(render(hub(), "overview")).not.toContain("viewing this course as a lab member");
  });

  it("has no posting box on Discussions", () => {
    expect(render(viewer, "discussions")).not.toContain('name="body"');
    expect(render(viewer, "discussions")).toContain("No announcements yet.");
  });

  it("hides attendance and check-in on Sessions", () => {
    const out = render(viewer, "sessions");
    expect(out).not.toContain("attended");
    expect(out).not.toContain("Check in");
    expect(out).toContain("Kickoff");
    const student = render(hub(), "sessions");
    expect(student).toContain("attended");
    expect(student).toContain("Check in");
  });

  it("lists instructors but no students on People", () => {
    const out = render(viewer, "people");
    expect(out).toContain("Grace Hopper");
    expect(out).not.toContain("Students");
    expect(render(hub(), "people")).toContain("Alan Turing");
  });
});
