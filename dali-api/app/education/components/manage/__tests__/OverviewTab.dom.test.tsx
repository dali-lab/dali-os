// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/components/doc", () => ({ DocEditor: () => <div>description editor</div> }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: React.ReactNode }) => children }));

import { ManageCourse } from "../ManageCourse";
import { buildSetupItems } from "../OverviewTab";
import { answer, button, courseData, find, header, mountCourse, NOW, press, text } from "./fixtures";

const show = (over: Record<string, unknown> = {}, offering: Record<string, unknown> = {}, options = {}) => {
  const data = courseData(over, offering);
  return mountCourse(<ManageCourse course={header(data)} data={data} />, { url: "/education/off1", ...options });
};
const FUTURE = new Date("2027-02-01T04:59:00Z");
const draft = { status: "Draft", registrationClosesAt: FUTURE };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("the course's next step", () => {
  it("can't publish a draft until the required setup is done", async () => {
    const posts = await show({}, { ...draft, sessions: [] });
    expect(text()).toContain("Before you open sign-up");
    const open = button("Open sign-up")!;
    expect(open.getAttribute("aria-disabled")).toBe("true");
    await press(open);
    expect(posts).toEqual([]);
  });

  it("opens sign-up once setup is done", async () => {
    const posts = await show({}, draft);
    await press(button("Open sign-up"));
    expect(posts).toEqual([{ intent: "set-status", status: "Published" }]);
  });

  it("says Publish when sign-up opens on a later day", async () => {
    await show({}, { ...draft, registrationOpensAt: new Date("2027-01-20T15:00:00Z") });
    expect(button("Publish")).toBeTruthy();
    expect(button("Open sign-up")).toBeUndefined();
  });

  it("asks before closing sign-up and starting the course", async () => {
    const posts = await show({}, { registrationClosesAt: FUTURE });
    await press(button("Start course"));
    expect(posts).toEqual([]);
    await answer("Start");
    expect(posts).toEqual([{ intent: "close-sign-up" }]);
  });

  it("asks before reopening a closed out course", async () => {
    const posts = await show({}, { closedOutAt: NOW, status: "Archived" });
    await press(button("Reopen"));
    await answer("Reopen");
    expect(posts).toEqual([{ intent: "reopen-offering" }]);
  });

  it("has no step while the course is running", async () => {
    await show();
    expect(["Open sign-up", "Publish", "Start course", "Close out", "Reopen"].filter((l) => button(l))).toEqual([]);
  });
});

describe("Overview", () => {
  it("shows seats, sign-up, the next session and a way into it", async () => {
    await show({ applications: [{ id: "a", status: "Waitlisted" }] });
    expect(text()).toContain("2 of 20 filled");
    expect(text()).toContain("1 person on the waitlist");
    expect(text()).toContain("Sign-upClosed");
    expect(find("a", "Open session")?.getAttribute("href")).toBe("/education/off1?tab=sessions&open=s2");
  });

  it("shows what a failed action said", async () => {
    await show({}, draft, { reply: { error: "Add a session first" } });
    await press(button("Open sign-up"));
    expect(text()).toContain("Add a session first");
  });
});

describe("Instructors", () => {
  const external = { externalInstructors: [{ userId: "i1", name: "Ada Lovelace" }], isCore: true };

  it("asks before removing an external instructor", async () => {
    const posts = await show(external);
    await press(button("Remove Ada Lovelace"));
    await answer("Cancel");
    expect(posts).toEqual([]);
    await press(button("Remove Ada Lovelace"));
    await answer("Remove");
    expect(posts).toEqual([{ intent: "remove-external-instructor", userId: "i1" }]);
  });

  it("only Core can add, invite or remove", async () => {
    await show({ ...external, isCore: false });
    expect(text()).toContain("From outside the lab");
    expect(["Add", "Invite from outside", "Remove Ada Lovelace"].filter((l) => button(l))).toEqual([]);
  });
});

describe("someone who runs the course", () => {
  const hrefs = () => Array.from(document.body.querySelectorAll("a")).map((a) => a.getAttribute("href"));

  it("can open the sign-up page while it takes sign-ups", async () => {
    await show({}, { registrationClosesAt: FUTURE });
    expect(find("a", "Sign-up page")?.getAttribute("href")).toBe("/education/off1?as=applicant");
  });

  it("stays in the instructor view from tab to tab when they are also taking it", async () => {
    const data = courseData({}, {});
    await mountCourse(<ManageCourse course={header(data)} data={data} ownPlace />, { url: "/education/off1?as=manage" });
    expect(find("a", "Your course page")?.getAttribute("href")).toBe("/education/off1");
    const tabs = hrefs().filter((h) => h?.includes("tab="));
    expect(tabs.length).toBeGreaterThan(3);
    for (const href of tabs) expect(href).toContain("as=manage");
  });
});

it.each([
  ["", false],
  ["<p></p>", false],
  ["<p> </p><p><br></p>", false],
  ["<p>Learn <b>React</b></p>", true],
  ["Plain words", true],
])("counts the description %j as written: %s", (descriptionHtml, written) => {
  const items = (html: string) => JSON.stringify(buildSetupItems(courseData({ descriptionHtml: html }, draft) as never));
  expect(items(descriptionHtml) === items("<p>Something</p>")).toBe(written);
});
