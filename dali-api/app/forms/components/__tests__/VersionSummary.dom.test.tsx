// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/ui/floating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui/floating")>()),
  Popover: ({ trigger, children }: { trigger: React.ReactElement | ((open: boolean) => React.ReactElement); children: React.ReactNode | ((close: () => void) => React.ReactNode) }) =>
    createElement("div", null, typeof trigger === "function" ? trigger(false) : trigger, typeof children === "function" ? children(() => {}) : children),
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
  Select: ({ options }: { options: { value: string; label: string }[] }) =>
    createElement("ul", { "aria-label": "slots" }, options.map((o) => createElement("li", { key: o.value }, o.label))),
}));
vi.mock("~/forms/components/FormTracker", () => ({
  FormTracker: () => createElement("div", { "data-testid": "tracker" }),
}));

import { VersionSummary } from "~/forms/components/VersionSummary";

let container: HTMLDivElement;
let root: Root;

const base = { answered: 12, skipped: 4 };
const data = (questions: unknown[], over: Record<string, unknown> = {}) =>
  ({ versionId: "v1", slotOptions: [], filterQuestions: [], summary: { total: 16, questions }, ...over }) as never;

function Where() {
  return createElement("output", null, useLocation().search);
}

async function mount(d: unknown, entry = "/forms/edit/f1?view=results&version=2", tracker: unknown = null, totalCount?: number) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter(
    [
      {
        path: "/forms/edit/f1",
        element: createElement(
          "div",
          null,
          createElement(VersionSummary, { formId: "f1", versionNumber: 2, data: d as never, tracker: tracker as never, lead: null, totalCount }),
          createElement(Where),
        ),
      },
    ],
    { initialEntries: [entry] },
  );
  await act(async () => root.render(createElement(RouterProvider, { router })));
}

const click = (el: Element | null | undefined) =>
  act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(text));

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("VersionSummary", () => {
  it("shows the no responses empty state for an empty version", async () => {
    await mount(data([], { summary: { total: 0, questions: [] } }));
    expect(container.textContent).toContain("No responses yet");
    expect(container.querySelector("[data-empty-state-art=\"answer-card\"]")).not.toBeNull();
  });

  it("shows the question number, label and answered line", async () => {
    await mount(data([{ kind: "choice", key: "a", number: 2, label: "Pick one", ...base, bars: [] }]));
    expect(container.textContent).toContain("Q2");
    expect(container.textContent).toContain("Pick one");
    expect(container.textContent).toContain("12 answered, 4 skipped");
  });

  it("shows a bar with count and percent for each option, and Other muted", async () => {
    await mount(
      data([
        {
          kind: "choice",
          key: "a",
          number: 1,
          label: "Pick",
          ...base,
          bars: [
            { label: "Yes", count: 9, percent: 75 },
            { label: "No", count: 0, percent: 0 },
            { label: "Other", count: 3, percent: 25, other: true },
          ],
        },
      ]),
    );
    expect(container.textContent).toContain("Yes");
    expect(container.textContent).toContain("75%");
    expect(container.textContent).toContain("No");
    expect(container.textContent).toContain("Other");
    const fills = [...container.querySelectorAll<HTMLElement>("[data-bar]")];
    expect(fills.map((f) => f.style.width)).toEqual(["100%", "0%", "33.33333333333333%"]);
    expect(fills[2].className).toContain("bg-os-grey/30");
    expect(fills[0].className).toContain("bg-os-accent/30");
  });

  it("gives option and skill labels their own full-width line below sm, truncating only from sm", async () => {
    await mount(
      data([
        { kind: "choice", key: "a", number: 1, label: "Pick", ...base, bars: [{ label: "A long option label", count: 1, percent: 100 }] },
        { kind: "skills", key: "s", number: 2, label: "Skills", ...base, skills: [{ skill: "React", rated: 1, average: 4, distribution: [0, 0, 0, 0, 1, 0] }] },
      ]),
    );
    const labels = [...container.querySelectorAll<HTMLElement>("span[title]")];
    expect(labels.map((l) => l.textContent)).toEqual(["A long option label", "React"]);
    for (const label of labels) {
      const classes = label.className.split(" ");
      expect(classes).toEqual(expect.arrayContaining(["w-full", "sm:w-[152px]", "sm:truncate"]));
      expect(classes).not.toContain("truncate");
      expect(label.parentElement!.className.split(" ")).toEqual(expect.arrayContaining(["flex-wrap", "sm:flex-nowrap"]));
    }
  });

  it("shows one row per skill with the average out of 5", async () => {
    await mount(
      data([
        {
          kind: "skills",
          key: "s",
          number: 1,
          label: "Skills",
          ...base,
          skills: [
            { skill: "React", rated: 3, average: 3.8, distribution: [0, 0, 1, 0, 1, 1] },
            { skill: "Figma", rated: 0, average: null, distribution: [0, 0, 0, 0, 0, 0] },
          ],
        },
      ]),
    );
    expect(container.textContent).toContain("React");
    expect(container.textContent).toContain("3.8 of 5");
    expect(container.textContent).toContain("Figma");
    expect(container.textContent).toContain("Not rated");
  });

  it("shows the scale average large above five bars", async () => {
    await mount(
      data([
        {
          kind: "scale",
          key: "n",
          number: 1,
          label: "Rate it",
          ...base,
          average: 3.5,
          bars: [1, 2, 3, 4, 5].map((n) => ({ label: String(n), count: n, percent: n })),
        },
      ]),
    );
    expect(container.textContent).toContain("3.5");
    expect(container.querySelectorAll("[data-bar]")).toHaveLength(5);
  });

  it("shows number stats", async () => {
    await mount(
      data([{ kind: "number", key: "n", number: 1, label: "Hours", ...base, count: 10, average: 4.5, lowest: 1, highest: 9 }]),
    );
    for (const text of ["Count", "10", "Average", "4.5", "Lowest", "Highest", "9"]) {
      expect(container.textContent).toContain(text);
    }
  });

  it("links text questions to the Responses table", async () => {
    await mount(data([{ kind: "text", key: "t", number: 1, label: "Why", ...base }]), "/forms/edit/f1?view=results&version=2&slot=Tue");
    expect(button("Read 12 answers")).toBeTruthy();
    await click(button("Read 12 answers"));
    const search = container.querySelector("output")!.textContent!;
    expect(search).toContain("show=responses");
    expect(search).toContain("view=results");
    expect(search).toContain("slot=Tue");
  });

  it("offers the CSV export", async () => {
    await mount(data([{ kind: "text", key: "t", number: 1, label: "Why", ...base }]));
    const csv = [...container.querySelectorAll("a")].find((a) => a.textContent === "Export")!;
    expect(csv.getAttribute("href")).toBe("/forms/responses/f1/export.csv?version=2");
  });

  it("has no search box, puts the slot in the filter bar, and keeps the tracker above the rows", async () => {
    await mount(
      data([{ kind: "text", key: "t", number: 1, label: "Why", ...base }], { slotOptions: ["level-up", "Tue 3pm"] }),
      undefined,
      { expected: 5, responded: 3 },
    );
    expect(container.querySelector("input")).toBeNull();
    expect(button("Filter")).toBeTruthy();
    const tracker = container.querySelector('[data-testid="tracker"]')!;
    const section = container.querySelector("section")!;
    expect(tracker.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("counts against the whole version when filters narrow the summary", async () => {
    await mount(data([], { summary: { total: 12, questions: [] }, slotOptions: ["Tue 3pm"] }), "/forms/edit/f1?view=results&version=2&slot=Tue%203pm", null, 40);
    expect(container.textContent).toContain("12 of 40 responses");
    expect([...container.querySelectorAll("a")].some((a) => a.textContent === "Export 12")).toBe(true);
  });
});


describe("VersionSummary conditional questions", () => {
  it("shows who was asked under the answered line", async () => {
    await mount(
      data([
        {
          kind: "text",
          key: "p",
          number: 5,
          label: "Portfolio",
          answered: 9,
          skipped: 6,
          asked: { count: 15, who: "who picked Design in Q4" },
        },
      ]),
    );
    expect(container.textContent).toContain("9 answered, 6 skipped");
    expect(container.textContent).toContain("Asked 15 people who picked Design in Q4");
  });

  it("uses the singular for one person and shows nothing for an unconditional question", async () => {
    await mount(
      data([
        { kind: "text", key: "p", number: 1, label: "P", answered: 1, skipped: 0, asked: { count: 1, who: "who picked No in Q1" } },
        { kind: "text", key: "q", number: 2, label: "Q", ...base },
      ]),
    );
    expect(container.textContent).toContain("Asked 1 person who picked No in Q1");
    expect(container.textContent?.match(/Asked/g)).toHaveLength(1);
  });
});
