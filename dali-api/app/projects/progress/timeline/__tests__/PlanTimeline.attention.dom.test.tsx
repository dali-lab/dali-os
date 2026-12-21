// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PlanTimeline, weeksOverLabel, type PlanTimelineProps, type TimelineOverrun } from "../PlanTimeline";
import { columnsForTerm, type TimelineRow } from "../sources";
import type { HoverModel } from "../hover";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const TERM = { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" };

const hover: HoverModel = { kind: "epic", kicker: "EPIC", title: "Onboarding", status: { tone: "progress", label: "x" }, summary: "", stories: [], unstoried: null, hint: null };

function row(id: string, over: Partial<TimelineRow> = {}): TimelineRow {
  return {
    id,
    kind: "epic",
    title: id,
    startMs: d("2026-04-06"),
    endMs: d("2026-04-19"),
    tone: "progress",
    statusLabel: "In progress",
    done: 1,
    total: 3,
    muted: false,
    children: [],
    hover,
    ...over,
  };
}

const overrun: TimelineOverrun = {
  weeksOver: 3,
  hover: { kind: "attention", kicker: "Needs a look", title: "Late epic ran past its end", body: "Planned for Sprints 1 to 3. 3 tasks are still open." },
};

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function setup(over: Partial<PlanTimelineProps> = {}) {
  const props: PlanTimelineProps = {
    columns: columnsForTerm(TERM, d("2026-05-06")),
    rows: [row("late"), row("fine", { endMs: d("2026-05-30") })],
    milestones: [],
    todayMs: d("2026-05-06"),
    audience: "team",
    selected: null,
    panelOpen: false,
    editable: true,
    columnHover: (c) => ({ kind: "week", kicker: "W", title: c.label, dates: "", counts: null, hint: null }),
    emptyText: "Empty",
    measuredWidth: 1100,
    ...over,
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PlanTimeline {...props} />));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});

describe("PlanTimeline overruns", () => {
  it("outlines an epic past its end and draws a dashed overrun to today", () => {
    const el = setup({ overruns: new Map([["late", overrun]]) });
    const box = el.querySelector('[data-overrun="late"]') as HTMLElement;
    expect(box.textContent).toBe("3 weeks over");
    expect(box.className).toContain("border-dashed");
    expect(el.querySelector('[data-bar="late"]')!.className).toContain("outline-os-amber");
    expect(el.querySelector('[data-overrun="fine"]')).toBeNull();
    expect(el.querySelector('[data-bar="fine"]')!.className).not.toContain("outline-os-amber");
  });

  it("draws nothing when no epic is overrunning", () => {
    const el = setup();
    expect(el.querySelector("[data-overrun]")).toBeNull();
  });

  it("draws no overrun box when today is still inside the bar", () => {
    const el = setup({ todayMs: d("2026-04-10"), columns: columnsForTerm(TERM, d("2026-04-10")), overruns: new Map([["late", overrun]]) });
    expect(el.querySelector('[data-overrun="late"]')).toBeNull();
  });

  it("words the overrun in weeks", () => {
    expect(weeksOverLabel(1)).toBe("1 week over");
    expect(weeksOverLabel(4)).toBe("4 weeks over");
  });
});
