// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PlanTimeline, type PlanTimelineProps } from "../PlanTimeline";
import { columnsForAllTerms, columnsForTerm, type TimelineRow } from "../sources";
import { MIN_COLUMN_PX, WEEK_COLUMN_PX } from "../layout";

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const TERM = { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" };

function row(over: Partial<TimelineRow> = {}): TimelineRow {
  return {
    id: "e1",
    kind: "epic",
    title: "Onboarding",
    startMs: d("2026-04-06"),
    endMs: d("2026-04-19"),
    tone: "progress",
    statusLabel: "In progress",
    done: 6,
    total: 11,
    muted: false,
    children: [
      {
        id: "s1",
        kind: "story",
        title: "Sign up",
        startMs: d("2026-04-06"),
        endMs: d("2026-04-12"),
        tone: "progress",
        statusLabel: "In progress",
        done: 1,
        total: 4,
        muted: false,
        children: [],
        hover: { kind: "story", kicker: "k", title: "Sign up", line: null, status: { tone: "progress", label: "x" }, meta: "", tasks: [], hint: null },
      },
    ],
    hover: { kind: "epic", kicker: "EPIC", title: "Onboarding", status: { tone: "progress", label: "x" }, summary: "", stories: [], unstoried: null },
    ...over,
  };
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function cleanup() {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
}

function find(text: string): HTMLElement | null {
  const all = Array.from(host!.querySelectorAll<HTMLElement>("*"));
  return all.find((el) => el.children.length === 0 && el.textContent === text) ?? null;
}

const screen = {
  getByText(text: string) {
    const el = find(text);
    if (!el) throw new Error(`no text ${text}`);
    return el;
  },
  queryByText: (text: string) => find(text),
  getByLabelText(label: string) {
    const el = host!.querySelector<HTMLElement>(`[aria-label="${label}"]`);
    if (!el) throw new Error(`no label ${label}`);
    return el;
  },
  queryByLabelText: (label: string) => host!.querySelector<HTMLElement>(`[aria-label="${label}"]`),
  getByRole(_role: string, opts: { name: string }) {
    return screen.getByLabelText(opts.name);
  },
};

const fireEvent = {
  click(el: Element) {
    act(() => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  },
  pointerDown: (el: Element, init: { clientX: number }) => pointer(el, "pointerdown", init),
  pointerMove: (el: Element, init: { clientX: number }) => pointer(el, "pointermove", init),
  pointerUp: (el: Element) => pointer(el, "pointerup", { clientX: 0 }),
  pointerCancel: (el: Element) => pointer(el, "pointercancel", { clientX: 0 }),
};

function pointer(el: Element, type: string, init: { clientX: number }) {
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: init.clientX }));
  });
}

function setup(over: Partial<PlanTimelineProps> = {}) {
  const props: PlanTimelineProps = {
    columns: columnsForTerm(TERM, d("2026-04-22")),
    rows: [row()],
    milestones: [],
    todayMs: d("2026-04-22"),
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
  return { props, container: host };
}

afterEach(cleanup);

describe("PlanTimeline", () => {
  it("shows week headers and the epic bar label, scrolling only sideways", () => {
    const { container } = setup();
    expect(screen.getByText("Wk 4").closest("[data-current]")).not.toBeNull();
    expect(screen.getByLabelText("Onboarding")).toBeTruthy();
    expect(screen.getByText("In progress  6/11")).toBeTruthy();
    expect(container.querySelector(".overflow-auto, .overflow-y-auto")).toBeNull();
  });

  it("scrolls the week grid sideways on a phone, keeping the epic names in place and every week number whole", () => {
    const { props, container } = setup({ measuredWidth: 335 });
    const scroller = container.querySelector<HTMLElement>("[data-timeline-scroll]")!;
    expect(scroller.className).toContain("overflow-x-auto");
    const grid = scroller.firstElementChild as HTMLElement;
    expect(grid.style.minWidth).toBe(`${props.columns.length * MIN_COLUMN_PX}px`);
    expect(scroller.contains(container.querySelector('[data-label="e1"]'))).toBe(false);
    expect(scroller.querySelectorAll("[data-column]")).toHaveLength(props.columns.length);
  });

  it("gives each week room and scrolls sideways, opening on the current week", () => {
    const { props, container } = setup({ measuredWidth: 1100 });
    const scroller = container.querySelector<HTMLElement>("[data-timeline-scroll]")!;
    expect(scroller.className).toContain("overflow-x-auto");
    const grid = scroller.firstElementChild as HTMLElement;
    expect(grid.style.minWidth).toBe(`${props.columns.length * WEEK_COLUMN_PX}px`);
    expect(scroller.scrollLeft).toBeGreaterThan(0);
    expect(scroller.className).toContain("snap-x snap-mandatory");
    expect(scroller.querySelector("[data-column]")!.className).toContain("snap-start");
  });

  it("zooms the weeks in and out and keeps the same weeks in the middle", () => {
    const onWeekPxChange = vi.fn();
    const { props, container } = setup({ onWeekPxChange });
    const weeks = props.columns.length;
    const scroller = container.querySelector<HTMLElement>("[data-timeline-scroll]")!;
    const grid = scroller.firstElementChild as HTMLElement;
    fireEvent.click(screen.getByLabelText("Zoom out"));
    expect(onWeekPxChange).toHaveBeenLastCalledWith(120);
    Object.defineProperty(scroller, "clientWidth", { value: 860 });
    scroller.scrollLeft = 400;
    fireEvent.click(screen.getByLabelText("Zoom in"));
    expect(onWeekPxChange).toHaveBeenLastCalledWith(240);
    act(() => root!.render(<PlanTimeline {...props} weekPx={240} />));
    expect(grid.style.minWidth).toBe(`${weeks * 240}px`);
    expect(scroller.scrollLeft).toBeCloseTo((400 + 430) * (240 / WEEK_COLUMN_PX) - 430);
  });

  it("turns off Zoom out once every week fits and Zoom in at the widest", () => {
    const zoom = (label: string) => screen.getByLabelText(label) as HTMLButtonElement;
    setup({ onWeekPxChange: vi.fn(), weekPx: MIN_COLUMN_PX });
    expect([zoom("Zoom out").disabled, zoom("Zoom in").disabled]).toEqual([true, false]);
    cleanup();
    setup({ onWeekPxChange: vi.fn(), weekPx: 400 });
    expect([zoom("Zoom out").disabled, zoom("Zoom in").disabled]).toEqual([false, true]);
  });

  it("offers zoom only on a week grid that can save it", () => {
    setup();
    expect(screen.queryByLabelText("Zoom in")).toBeNull();
    cleanup();
    setup({ onWeekPxChange: vi.fn(), columns: columnsForAllTerms([TERM], d("2026-04-22")) });
    expect(screen.queryByLabelText("Zoom in")).toBeNull();
  });

  it("runs the grid down the page only when asked to", () => {
    const { container } = setup({ fill: true });
    expect(container.querySelector("[data-timeline]")!.className).toContain("md:min-h-");
    cleanup();
    expect(setup().container.querySelector("[data-timeline]")!.className).not.toContain("md:min-h-");
  });

  it("fits every term to the width with no sideways scroll", () => {
    const columns = columnsForAllTerms([TERM], d("2026-04-22"));
    const { container } = setup({ measuredWidth: 1100, columns });
    expect(container.querySelector("[data-timeline-scroll]")).toBeNull();
  });

  it("expands an epic into story rows", () => {
    setup();
    expect(screen.queryByText("Sign up")).toBeNull();
    fireEvent.click(screen.getByLabelText("Expand Onboarding"));
    expect(screen.getByText("Sign up")).toBeTruthy();
  });

  it("refits compactly when a panel is open and highlights the selection", () => {
    const { container } = setup({ panelOpen: true, selected: { type: "epic", id: "e1" } });
    expect(container.querySelector("[data-timeline]")!.getAttribute("data-compact")).toBe("1");
    expect(screen.getByText("4")).toBeTruthy();
    expect(screen.queryByText("Wk 4")).toBeNull();
    expect(screen.queryByText("In progress  6/11")).toBeNull();
    expect(container.querySelector("[data-bar='e1']")!.className).toContain("ring-2");
  });

  it("writes milestone titles out in their week and only a marker when compact", () => {
    const milestones = [
      { id: "m1", title: "Code freeze and handoff docs drafted", due: null, more: 0, state: "none" as const, entries: [], columnKey: "26S:6", hover: { kind: "milestone" as const, kicker: "", title: "Code freeze and handoff docs drafted", dates: "", notes: null } },
    ];
    const wide = setup({ milestones });
    expect(screen.getByText("Milestones")).toBeTruthy();
    const title = wide.container.querySelector("[data-milestone-title]")!;
    expect(title.textContent).toBe("Code freeze and handoff docs drafted");
    expect(title.classList.contains("line-clamp-2")).toBe(true);
    cleanup();
    const narrow = setup({ milestones, panelOpen: true });
    expect(narrow.container.querySelector("[data-milestone-title]")).toBeNull();
    expect(narrow.container.querySelector("[data-milestone] .sr-only")?.textContent).toBe("Code freeze and handoff docs drafted");
  });

  it("counts the other milestones in a busy week", () => {
    const milestones = [
      { id: "m1", title: "Low-fi wireframes", due: null, more: 1, state: "none" as const, entries: [], columnKey: "26S:3", hover: { kind: "milestone" as const, kicker: "", title: "Low-fi wireframes", dates: "", notes: null, also: ["Prod Tales"] } },
    ];
    const { container } = setup({ milestones });
    expect(container.querySelector("[data-milestone]")!.textContent).toContain("+1");
  });

  it("shows a milestone's deadline under its title, with a check mark", () => {
    const milestones = [
      { id: "m1", title: "Code freeze", due: "Due Dec 4", more: 0, state: "none" as const, entries: [], columnKey: "26S:6", hover: { kind: "milestone" as const, kicker: "", title: "Code freeze", dates: "", notes: null } },
    ];
    const { container } = setup({ milestones });
    const chip = container.querySelector("[data-milestone]")!;
    expect(chip.querySelector("[data-milestone-due]")?.textContent).toBe("Due Dec 4");
    expect(chip.querySelector('svg[data-state="none"]')).not.toBeNull();
  });

  it("keeps clear of the week's borders", () => {
    const milestones = [
      { id: "m1", title: "Bug hunt", due: null, more: 0, state: "none" as const, entries: [], columnKey: "26S:6", hover: { kind: "milestone" as const, kicker: "", title: "Bug hunt", dates: "", notes: null } },
    ];
    const { container } = setup({ milestones });
    const chip = container.querySelector<HTMLElement>("[data-milestone]")!;
    expect(chip.style.left).toContain("+ 4px");
    expect(chip.style.width).toContain("- 8px");
    expect(chip.querySelector("[data-milestone-due]")).toBeNull();
  });

  it("does not tint the weeks that have milestones", () => {
    const milestones = [
      { id: "m1", title: "Bug hunt", due: null, more: 0, state: "none" as const, entries: [], columnKey: "26S:6", hover: { kind: "milestone" as const, kicker: "", title: "Bug hunt", dates: "", notes: null } },
    ];
    const { container } = setup({ milestones });
    expect(container.innerHTML).not.toContain("bg-os-amber/10");
  });

  it("leaves out the milestones row when there are none", () => {
    setup({ milestones: [] });
    expect(screen.queryByText("Milestones")).toBeNull();
  });

  it("opens the epic when its bar is clicked", () => {
    const onOpen = vi.fn();
    setup({ onOpen });
    fireEvent.click(screen.getByLabelText("Onboarding"));
    expect(onOpen).toHaveBeenCalledWith("epic", "e1");
  });

  it("reports a week click", () => {
    const onColumnClick = vi.fn();
    setup({ onColumnClick });
    fireEvent.click(screen.getByText("Wk 3"));
    expect(onColumnClick.mock.calls[0]![0].week).toBe(3);
  });

  it("drags an epic end to a whole week and reports the snapped dates", () => {
    const onReschedule = vi.fn(async () => {});
    const { container } = setup({ onReschedule });
    const grid = container.querySelector("[data-timeline-grid]") as HTMLElement;
    grid.getBoundingClientRect = () => ({ left: 240, width: 860, top: 0, height: 0, right: 1100, bottom: 0, x: 240, y: 0, toJSON() {} });
    const handle = container.querySelector("[data-bar='e1'] [data-handle='end']") as HTMLElement;
    fireEvent.pointerDown(handle, { clientX: 500 });
    fireEvent.pointerMove(handle, { clientX: 240 + 860 * 0.45 });
    fireEvent.pointerUp(handle);
    expect(onReschedule).toHaveBeenCalledWith("e1", { startMs: d("2026-04-06"), endMs: d("2026-05-03") }, "end");
  });

  it("does not call reschedule when the edge lands where it started", () => {
    const onReschedule = vi.fn();
    const { container } = setup({ onReschedule });
    const handle = container.querySelector("[data-bar='e1'] [data-handle='start']") as HTMLElement;
    fireEvent.pointerDown(handle, { clientX: 300 });
    fireEvent.pointerUp(handle);
    expect(onReschedule).not.toHaveBeenCalled();
  });

  it("drops a drag the browser cancels, without rescheduling", () => {
    const onReschedule = vi.fn();
    const { container } = setup({ onReschedule });
    const grid = container.querySelector("[data-timeline-grid]") as HTMLElement;
    grid.getBoundingClientRect = () => ({ left: 240, width: 860, top: 0, height: 0, right: 1100, bottom: 0, x: 240, y: 0, toJSON() {} });
    const handle = container.querySelector("[data-bar='e1'] [data-handle='end']") as HTMLElement;
    fireEvent.pointerDown(handle, { clientX: 500 });
    fireEvent.pointerMove(handle, { clientX: 240 + 860 * 0.45 });
    fireEvent.pointerCancel(handle);
    fireEvent.pointerUp(handle);
    expect(onReschedule).not.toHaveBeenCalled();
  });

  it("widens the epic edge handles on touch screens only", () => {
    const { container } = setup({ onReschedule: vi.fn() });
    for (const edge of ["start", "end"]) {
      const cls = container.querySelector(`[data-bar='e1'] [data-handle='${edge}']`)!.className;
      expect(cls).toContain("w-1.5");
      expect(cls).toContain("touch:w-4");
    }
  });

  it("is read-only for partners: no handles, no row actions", () => {
    const { container } = setup({ audience: "partner", editable: false, onReschedule: vi.fn() });
    expect(container.querySelector("[data-handle]")).toBeNull();
    expect(screen.queryByLabelText("Add story")).toBeNull();
  });

  it("offers Add story on epic rows for editors only", () => {
    setup();
    expect(screen.getByLabelText("Add story")).toBeTruthy();
    cleanup();
    setup({ editable: false });
    expect(screen.queryByLabelText("Add story")).toBeNull();
  });

  it("marks unscheduled epics and draws backlog epics dashed", () => {
    setup({ rows: [row({ startMs: null, endMs: null, children: [] }), row({ id: "e2", tone: "backlog", children: [] })] });
    expect(screen.getByText("Not scheduled")).toBeTruthy();
    expect(document.querySelector("[data-bar='e2']")!.className).toContain("border-dashed");
  });

  it("shows the empty text with no rows", () => {
    setup({ rows: [], emptyArt: "timeline-bars" });
    expect(screen.getByText("Empty")).toBeTruthy();
    expect(screen.getByText("No epics yet")).toBeTruthy();
    expect(document.querySelector('[data-empty-state-art="timeline-bars"]')).not.toBeNull();
  });
});

describe("PlanTimeline width", () => {
  it("measures the grid that comes after an empty state", () => {
    const watched = new Set<Element>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private el: Element | null = null;
        observe(el: Element) {
          this.el = el;
          watched.add(el);
        }
        disconnect() {
          if (this.el) watched.delete(this.el);
        }
        unobserve() {}
      },
    );
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 1100, left: 0, right: 1100, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect);
    const over = { measuredWidth: undefined, onClearFilters: () => {} };
    const { props } = setup({ ...over, rows: [] });
    for (let i = 0; i < 2; i++) {
      act(() => root!.render(<PlanTimeline {...props} rows={[row()]} />));
      expect([...watched]).toEqual([host!.querySelector("[data-timeline]")]);
      expect(host!.querySelector("[data-bar='e1']")!.textContent).toContain("In progress  6/11");
      act(() => root!.render(<PlanTimeline {...props} rows={[]} />));
      expect(watched.size).toBe(0);
    }
    rect.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe("PlanTimeline Not scheduled group", () => {
  const unscheduled = row({ id: "e2", title: "Someday", startMs: null, endMs: null, children: [] });

  it("puts a Not scheduled header before the first epic without weeks when grouping is on", () => {
    setup({ rows: [row(), unscheduled], groupUnscheduled: true });
    const groups = host!.querySelectorAll('[data-group="unscheduled"]');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.textContent).toBe("Not scheduled");
    const order = Array.from(host!.querySelectorAll("[data-label]")).map((el) => el.getAttribute("data-label"));
    expect(order).toEqual(["e1", "e2"]);
    expect(groups[0]!.nextElementSibling?.getAttribute("data-label")).toBe("e2");
  });

  it("shows no header without grouping or when every epic is scheduled", () => {
    setup({ rows: [row(), unscheduled] });
    expect(host!.querySelector('[data-group="unscheduled"]')).toBeNull();
    cleanup();
    setup({ rows: [row()], groupUnscheduled: true });
    expect(host!.querySelector('[data-group="unscheduled"]')).toBeNull();
  });

  it("keeps grid rows as tall as label rows so the two columns stay aligned", () => {
    setup({ rows: [row(), unscheduled], groupUnscheduled: true });
    expect(host!.querySelectorAll("[data-row]")).toHaveLength(2);
  });
});

describe("PlanTimeline expand all", () => {
  it("opens every epic's stories when expandAll is on and lets one be collapsed", () => {
    setup({ expandAll: true });
    expect(screen.getByText("Sign up")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Collapse Onboarding"));
    expect(screen.queryByText("Sign up")).toBeNull();
  });

  it("starts collapsed when expandAll is off", () => {
    setup({ expandAll: false });
    expect(screen.queryByText("Sign up")).toBeNull();
  });

  it("offers to clear filters when they hide every epic", () => {
    const onClearFilters = vi.fn();
    setup({ rows: [], onClearFilters });
    expect(screen.queryByText("No epics yet")).toBeNull();
    act(() => screen.getByText("Clear filters").click());
    expect(onClearFilters).toHaveBeenCalledOnce();
  });
});
