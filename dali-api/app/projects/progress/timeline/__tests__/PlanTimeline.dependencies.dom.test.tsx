// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { buildDependencyIndex, type DependencyNode } from "~/projects/lib/blocked";
import { PlanTimeline, type PlanTimelineProps } from "../PlanTimeline";
import { columnsForTerm, type TimelineRow } from "../sources";

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const TERM = { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" };

const hover = { kind: "epic" as const, kicker: "EPIC", title: "x", status: { tone: "progress" as const, label: "x" }, summary: "", stories: [], unstoried: null, hint: null };
const storyHover = { kind: "story" as const, kicker: "k", title: "x", line: null, status: { tone: "progress" as const, label: "x" }, meta: "", tasks: [], hint: null };

function row(id: string, title: string, start: string, end: string, over: Partial<TimelineRow> = {}): TimelineRow {
  return {
    id,
    kind: "epic",
    title,
    startMs: d(start),
    endMs: d(end),
    tone: "progress",
    statusLabel: "In progress",
    done: 2,
    total: 7,
    muted: false,
    children: [],
    hover,
    ...over,
  };
}

function story(id: string, title: string, start: string, end: string, dependsOn: string[] = []): TimelineRow {
  return row(id, title, start, end, { kind: "story", dependsOn, hover: storyHover });
}

const node = (id: string, title: string, status: string, dependsOn: string[] = []): DependencyNode => ({ id, title, status, dependsOn });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  document.body.innerHTML = "";
});

function setup(rows: TimelineRow[], nodes: DependencyNode[], over: Partial<PlanTimelineProps> = {}) {
  const props: PlanTimelineProps = {
    columns: columnsForTerm(TERM, d("2026-04-22")),
    rows,
    milestones: [],
    todayMs: d("2026-04-22"),
    audience: "team",
    selected: null,
    panelOpen: false,
    editable: true,
    columnHover: (c) => ({ kind: "week", kicker: "W", title: c.label, dates: "", counts: null, hint: null }),
    emptyText: "Empty",
    measuredWidth: 1100,
    dependencies: buildDependencyIndex(nodes),
    ...over,
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PlanTimeline {...props} />));
  return host;
}

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const arrows = () => Array.from(host!.querySelectorAll<SVGGElement>("[data-arrow]"));

describe("PlanTimeline dependency arrows", () => {
  const nodes = [node("e1", "Trail reports", "InProgress"), node("e2", "Map layers", "Todo", ["e1"])];

  it("draws a solid grey arrow when the dependent starts after the blocker ends", () => {
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-27", "2026-05-10", { dependsOn: ["e1"] })], nodes);
    expect(arrows()).toHaveLength(1);
    const arrow = arrows()[0]!;
    expect(arrow.dataset.arrow).toBe("ok");
    expect(arrow.dataset.blocker).toBe("e1");
    expect(arrow.dataset.dependent).toBe("e2");
    const path = arrow.querySelector("[data-arrow-line]")!;
    expect(path.getAttribute("stroke-dasharray")).toBeNull();
    expect(path.getAttribute("stroke-width")).toBe("2");
    expect(path.getAttribute("class")).toContain("stroke-muted-foreground");
  });

  it("draws a background halo under the line and a dot where it leaves the blocker", () => {
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-27", "2026-05-10", { dependsOn: ["e1"] })], nodes);
    const arrow = arrows()[0]!;
    const line = arrow.querySelector("[data-arrow-line]")!;
    const halo = arrow.querySelector("[data-arrow-halo]")!;
    expect(halo.getAttribute("d")).toBe(line.getAttribute("d"));
    expect(halo.getAttribute("class")).toContain("stroke-background");
    expect(halo.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const dot = arrow.querySelector("[data-arrow-start]")!;
    const [, x, y] = line.getAttribute("d")!.match(/^M ([\d.]+) ([\d.]+)/)!;
    expect([dot.getAttribute("cx"), dot.getAttribute("cy")]).toEqual([x, y]);
    expect(dot.getAttribute("class")).toContain("fill-muted-foreground");
  });

  it("draws a dashed amber arrow when the dependent starts before the blocker ends", () => {
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-13", "2026-05-10", { dependsOn: ["e1"] })], nodes);
    const arrow = arrows()[0]!;
    expect(arrow.dataset.arrow).toBe("conflict");
    const path = arrow.querySelector("[data-arrow-line]")!;
    expect(path.getAttribute("stroke-dasharray")).toBe("6 4");
    expect(path.getAttribute("class")).toContain("stroke-os-amber");
    expect(arrow.querySelector("[data-arrow-start]")!.getAttribute("class")).toContain("fill-os-amber");
  });

  it("shows what is wrong when the conflict arrow is hovered", async () => {
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-13", "2026-05-10", { dependsOn: ["e1"] })], nodes);
    const hit = arrows()[0]!.querySelector("[data-arrow-hit]")!;
    await act(async () => {
      hit.dispatchEvent(new MouseEvent("mouseenter"));
      await new Promise((r) => setTimeout(r, 300));
    });
    const tip = document.querySelector("[data-arrow-hover]")!;
    expect(tip.textContent).toContain("Map layers starts before Trail reports ends");
    expect(tip.textContent).toContain("Trail reports ends in week 3 and has 5 tasks left");
  });

  it("draws no arrow when either epic has no weeks", () => {
    setup(
      [row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-27", "2026-05-10", { dependsOn: ["e1"], startMs: null, endMs: null })],
      nodes,
    );
    expect(arrows()).toHaveLength(0);
  });

  it("draws story arrows only inside an expanded epic", () => {
    const stories = [story("s1", "Tiles", "2026-04-06", "2026-04-12"), story("s2", "Layers", "2026-04-13", "2026-04-19", ["s1"])];
    const all = [...nodes, node("s1", "Tiles", "Todo"), node("s2", "Layers", "Todo", ["s1"])];
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19", { children: stories })], all);
    expect(arrows()).toHaveLength(0);
    click(host!.querySelector('[aria-label="Expand Trail reports"]')!);
    expect(arrows().map((a) => [a.dataset.blocker, a.dataset.dependent, a.dataset.arrow])).toEqual([["s1", "s2", "ok"]]);
    click(host!.querySelector('[aria-label="Collapse Trail reports"]')!);
    expect(arrows()).toHaveLength(0);
  });

  it("draws no arrows without a dependency index", () => {
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-27", "2026-05-10", { dependsOn: ["e1"] })], nodes, {
      dependencies: undefined,
    });
    expect(arrows()).toHaveLength(0);
  });
});

describe("PlanTimeline blocked marks", () => {
  it("puts an icon-only mark on a blocked row label, with the text as its name", () => {
    setup([row("e1", "Trail reports", "2026-04-06", "2026-04-19"), row("e2", "Map layers", "2026-04-27", "2026-05-10", { dependsOn: ["e1"] })], [
      node("e1", "Trail reports", "InProgress"),
      node("e2", "Map layers", "Todo", ["e1"]),
    ]);
    const label = host!.querySelector('[data-label="e2"]')!;
    const mark = label.querySelector<HTMLElement>("[data-blocked-mark]")!;
    expect(mark.getAttribute("aria-label")).toBe("Blocked by Trail reports");
    expect(mark.textContent).toBe("");
    expect(host!.querySelector('[data-label="e1"] [data-blocked-mark]')).toBeNull();
  });

  it("shows no mark once the blocker is done", () => {
    setup([row("e2", "Map layers", "2026-04-27", "2026-05-10", { dependsOn: ["e1"] })], [node("e1", "Trail reports", "Done"), node("e2", "Map layers", "Todo", ["e1"])]);
    expect(host!.querySelector("[data-blocked-mark]")).toBeNull();
  });
});
