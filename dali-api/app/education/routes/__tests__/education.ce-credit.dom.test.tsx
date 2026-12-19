// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ redirectDartmouthToPortal: vi.fn() }));
vi.mock("~/education/lib/ce-credits.server", () => ({ myCeStatus: vi.fn(), submitReflection: vi.fn() }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("~/components/TermFilter", () => ({ TermFilter: () => null }));

import CeCreditPage, { ProgressTracker } from "../education.ce-credit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const session = {
  sessionId: "s1",
  offeringId: "o1",
  sequence: 1,
  offeringTitle: "Portfolio Workshop",
  offeringType: "Workshop",
  date: new Date("2026-11-04T18:00:00Z"),
  addedByAdmin: false,
};

function data(over: { reflection?: unknown; state?: string; ended?: boolean } = {}) {
  return {
    terms: [],
    selected: "t",
    term: { id: "t", code: "26F", season: "F", endDate: new Date("2026-12-12T00:00:00Z") },
    ended: over.ended ?? false,
    staff: false,
    status: {
      userId: "me",
      name: "Me",
      photoUrl: null,
      attended: [session],
      grants: [],
      reflection: over.reflection ?? null,
      completion: null,
      note: null,
      earnedFrom: "o1",
      state: over.state ?? "reflection_due",
      credits: 1,
      compliant: over.state === "auto",
    },
  };
}

const submitted = {
  id: "r1",
  sessionId: "s1",
  body: "Learned how to frame a case study",
  createdAt: new Date("2026-11-05T12:00:00Z"),
  updatedAt: new Date("2026-11-05T12:00:00Z"),
};

async function mount(loaderData: unknown) {
  const Stub = createRoutesStub([{ path: "/", loader: () => loaderData, Component: CeCreditPage }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => {});
}

const text = () => container.textContent ?? "";
const button = (label: string) =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("member CE credit page", () => {
  it("shows the reflection form before a reflection is submitted", async () => {
    await mount(data());
    expect(container.querySelector("textarea[name='body']")).not.toBeNull();
    expect(button("Submit reflection")).toBeDefined();
    const steps = container.querySelectorAll("[aria-label='CE credit progress'] li");
    expect([...steps].map((li) => li.textContent?.includes("done"))).toEqual([true, false, false]);
  });

  it("draws a 1px quiet connector between steps, left aligned, with a gap on each side", async () => {
    await mount(data());
    const tracker = container.querySelector("[aria-label='CE credit progress']")!;
    const lines = tracker.querySelectorAll("[data-step-line]");
    expect(lines.length).toBe(2);
    for (const line of lines) {
      const cls = line.className.split(/\s+/);
      expect(cls).toContain("h-px");
      expect(cls).toContain("mx-2");
      expect(cls).not.toContain("h-1");
      expect(cls).toContain("bg-os-container");
    }
    for (const li of tracker.querySelectorAll("li")) {
      expect(li.className).toContain("items-start");
      expect(li.className).not.toContain("text-center");
    }
  });

  it("keeps the dropdown caret inside the field box", async () => {
    await mount(data());
    const field = container.querySelector("[data-combobox]")!;
    expect(field.querySelector("input[role='combobox']")).not.toBeNull();
    expect(field.querySelector("svg")).not.toBeNull();
  });

  it("shows the progress tracker and a reflection summary once submitted", async () => {
    await mount(data({ reflection: submitted, state: "auto" }));
    const tracker = container.querySelector("[aria-label='CE credit progress']")!;
    expect(tracker.querySelectorAll("li").length).toBe(3);
    expect(tracker.textContent).not.toContain("Submitted Nov 5");
    expect(tracker.textContent).not.toContain("Complete for 26F");
    expect(text()).toContain("Portfolio Workshop · submitted Nov 5 · you can edit until Dec 12");
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("brings the form back with the saved text on Edit response, and Cancel returns", async () => {
    await mount(data({ reflection: submitted, state: "auto" }));
    await act(async () => button("Edit response")!.click());
    const textarea = container.querySelector<HTMLTextAreaElement>("textarea[name='body']")!;
    expect(textarea.value).toBe("Learned how to frame a case study");
    expect(button("Update reflection")).toBeDefined();
    await act(async () => button("Cancel")!.click());
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("offers only Edit response while the term is open", async () => {
    await mount(data({ reflection: submitted, state: "auto" }));
    expect(button("Edit response")).toBeDefined();
    expect(button("View")).toBeUndefined();
  });

  it("is read only after the term ends, with View opening the text in a floating dialog", async () => {
    await mount(data({ reflection: submitted, state: "auto", ended: true }));
    expect(button("Edit response")).toBeUndefined();
    expect(text()).toContain("read only");
    await act(async () => button("View")!.click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="my-reflection-title"]')!;
    expect(dialog.textContent).toContain("Learned how to frame a case study");
    expect(dialog.className).toContain("fixed");
  });

  it("fills finished steps with the done green", async () => {
    await mount(data({ reflection: submitted, state: "auto" }));
    const tracker = container.querySelector("[aria-label='CE credit progress']")!;
    expect(tracker.innerHTML).toContain("--os-status-done-fill");
    expect(tracker.innerHTML).not.toContain("bg-os-accent");
  });

  it("leaves the credit step open when Core marked it not complete", async () => {
    await mount(data({ reflection: submitted, state: "marked_incomplete" }));
    const steps = container.querySelectorAll("[aria-label='CE credit progress'] li");
    expect(steps[2].textContent).toContain("to do");
  });
});

describe("ProgressTracker worst cases", () => {
  it("lets long or unbreakable step labels wrap inside their column, with a gap between columns", async () => {
    const steps = [
      { title: "Veranstaltungsteilnahmebestätigung", done: true },
      { title: "Eine Reflexion schreiben und einreichen", done: false },
      { title: "Credit earned", done: false },
    ];
    const Stub = createRoutesStub([{ path: "/", Component: () => createElement(ProgressTracker, { steps }) }]);
    const c = document.createElement("div");
    document.body.appendChild(c);
    const r = createRoot(c);
    await act(async () => {
      r.render(createElement(Stub, { initialEntries: ["/"] }));
    });
    const lis = c.querySelectorAll("[aria-label='CE credit progress'] li");
    expect(lis).toHaveLength(3);
    for (const li of lis) {
      expect(li.className).toContain("min-w-0");
      expect(li.className).toContain("[overflow-wrap:anywhere]");
    }
    // Neighbouring labels never touch: every column but the last reserves a gap.
    expect(lis[0].className).toContain("pr-3");
    // One connector between each pair of circles, none after the last.
    expect(c.querySelectorAll("[data-step-line]")).toHaveLength(2);
    act(() => r.unmount());
    c.remove();
  });
});
