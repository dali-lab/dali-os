// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { JourneyProgressTab } from "../JourneyProgressTab";
import { StudioRail } from "../StudioChrome";

vi.setSystemTime(new Date("2027-01-10T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(node));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const blank = { done: false, lab: false, quiz: false, labStatus: null };
const modules = [
  { id: "m1", title: "Plan this story", hasLab: false, hasQuiz: true },
  { id: "m2", title: "Sketch it", hasLab: true, hasQuiz: false },
];
const data = (journeyActivity: unknown, sessions: unknown[] = []) =>
  ({ journeyActivity, offering: { sessions } }) as never;

const rowText = (name: string) =>
  Array.from(container.querySelectorAll("tbody tr")).find((r) => r.textContent?.includes(name))?.textContent ?? "";

describe("JourneyProgressTab", () => {
  it("explains what to do when no journey is paired", async () => {
    await mount(<JourneyProgressTab data={data(null)} />);
    expect(container.textContent).toBe("Pair a journey in Curriculum to follow students' progress here.");
  });

  it("says so when the journey has no modules or nobody is enrolled", async () => {
    await mount(<JourneyProgressTab data={data({ modules: [], students: [] })} />);
    expect(container.textContent).toBe("This journey has no modules yet.");
    act(() => root.unmount());
    await mount(<JourneyProgressTab data={data({ modules, students: [] })} />);
    expect(container.textContent).toBe("No approved students yet.");
  });

  it("shows each student's state per module, their total and when they were last active", async () => {
    await mount(
      <JourneyProgressTab
        data={data({
          modules,
          students: [
            {
              applicationId: "a1",
              name: "Ada Lovelace",
              startedAt: new Date("2027-01-02T15:00:00Z"),
              lastActiveAt: new Date("2027-01-04T15:00:00Z"),
              done: 1,
              modules: {
                m1: { ...blank, done: true, quiz: true },
                m2: { ...blank, labStatus: "Submitted" },
              },
            },
            {
              applicationId: "a2",
              name: "Alan Turing",
              startedAt: null,
              lastActiveAt: null,
              done: 0,
              modules: { m1: blank, m2: blank },
            },
          ],
        })}
      />,
    );
    expect(container.textContent).toContain("1 of 2 students have started the journey.");
    expect(rowText("Ada Lovelace")).toContain("Finished · Quiz passed");
    expect(rowText("Ada Lovelace")).toContain("Lab waiting for review");
    expect(rowText("Ada Lovelace")).toContain("1/2");
    expect(rowText("Ada Lovelace")).toContain("Jan 4");
    expect(rowText("Alan Turing")).toContain("0/2");
    expect(rowText("Alan Turing")).toMatch(/Not started$/);
    expect(Array.from(container.querySelectorAll("thead th")).map((th) => th.textContent)).toEqual([
      "Student",
      "M1",
      "M2",
      "Done",
      "Last active",
    ]);
  });
});

describe("StudioRail", () => {
  it("leaves out hidden sections", async () => {
    await mount(<StudioRail section="overview" onNav={() => {}} hidden={["journey"]} />);
    expect(container.textContent).not.toContain("Journey progress");
    act(() => root.unmount());
    await mount(<StudioRail section="overview" onNav={() => {}} />);
    expect(container.textContent).toContain("Journey progress");
  });
});
