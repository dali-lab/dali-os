// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mod as fixtureModule } from "~/journeys/lib/__tests__/fixtures";
import type { Journey, JourneyModule } from "~/journeys/lib/types";
import { JourneyGraph } from "../JourneyGraph";
import { FOCUS_ZOOM, NODE_HEIGHT, NODE_WIDTH } from "../graph-geometry";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = { width: 800, height: 600 };
const mod = (id: string, x: number, dependsOn: string[] = []) => fixtureModule(id, dependsOn, { position: { x, y: 0 } });
const chain = (n: number, gap: number) =>
  Array.from({ length: n }, (_, i) => mod(`m${i}`, i * gap, i ? [`m${i - 1}`] : []));
const journey = (modules: JourneyModule[]): Journey => ({ id: "j", title: "J", description: "", modules });

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VIEW.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEW.height);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(j: Journey, completed: string[] = []) {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root.render(<JourneyGraph journey={j} completed={new Set(completed)} selectedId={null} onSelect={() => {}} />),
  );
}

function view() {
  const layer = host.querySelector<HTMLElement>('[role="group"] > div')!;
  const [, x, y, k] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(layer.style.transform)!.map(Number);
  return { x, y, k };
}
const centredOn = (moduleIndex: number, gap: number) => {
  const { x, y, k } = view();
  return (
    k === FOCUS_ZOOM &&
    x + (moduleIndex * gap + NODE_WIDTH / 2) * k === VIEW.width / 2 &&
    y + (NODE_HEIGHT / 2) * k === VIEW.height / 2
  );
};

describe("journey map opening view", () => {
  it("zooms to the start module on a big map the learner hasn't started", async () => {
    await mount(journey(chain(10, 400)));
    expect(centredOn(0, 400)).toBe(true);
  });

  it("zooms to the module the learner is on next", async () => {
    await mount(journey(chain(10, 400)), ["m0", "m1", "m2"]);
    expect(centredOn(3, 400)).toBe(true);
  });

  it("shows the whole map when it is small enough to read", async () => {
    await mount(journey(chain(2, 300)));
    expect(view().k).toBeGreaterThanOrEqual(FOCUS_ZOOM);
    expect(centredOn(0, 300)).toBe(false);
  });

  it("shows the whole map once every module is done", async () => {
    const modules = chain(10, 400);
    await mount(journey(modules), modules.map((m) => m.id));
    expect(view().k).toBeLessThan(FOCUS_ZOOM);
  });

  it("still fits the whole map from the fit button", async () => {
    await mount(journey(chain(10, 400)));
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Fit to view"]')!.click());
    expect(view().k).toBeLessThan(FOCUS_ZOOM);
  });
});
