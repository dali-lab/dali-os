// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import {
  PIXEL_LAB_HREF,
  PixelTransitionHost,
  pixelEnterProps,
  requestPixelTransition,
  usePixelNavigate,
} from "./PixelTransition";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;
let releaseLab: () => void = () => {};

function Page() {
  const go = usePixelNavigate();
  return createElement(
    "div",
    null,
    createElement("button", { type: "button", onClick: (e: { currentTarget: Element }) => go("enter", "/lab", e.currentTarget) }, "Enter"),
    createElement("button", { type: "button", onClick: (e: { currentTarget: Element }) => go("leave", "/", e.currentTarget) }, "Leave"),
    createElement(PixelTransitionHost),
  );
}

function mount(withHost = true) {
  router = createMemoryRouter(
    [
      { path: "/", element: createElement(withHost ? Page : "div", null, "Home") },
      {
        path: "/lab",
        element: createElement("p", null, "In the lab"),
        loader: () => new Promise((resolve) => (releaseLab = () => resolve(null))),
      },
    ],
    { initialEntries: ["/"] },
  );
  if (!withHost) {
    router = createMemoryRouter(
      [
        { path: "/", element: createElement(NoHost) },
        { path: "/lab", element: createElement("p", null, "In the lab") },
      ],
      { initialEntries: ["/"] },
    );
  }
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(RouterProvider, { router })));
}

function NoHost() {
  const go = usePixelNavigate();
  return createElement("button", { type: "button", onClick: (e: { currentTarget: Element }) => go("enter", "/lab", e.currentTarget) }, "Enter");
}

const fakeCtx = { clearRect: vi.fn(), fillRect: vi.fn(), set globalAlpha(_: number) {}, set fillStyle(_: string) {} };

function motion(reduced: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduced && q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
}

beforeEach(() => {
  vi.useFakeTimers();
  HTMLCanvasElement.prototype.getContext = (() => fakeCtx) as never;
  fakeCtx.fillRect.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const press = async (label: string) => {
  await act(async () => {
    [...container.querySelectorAll("button")].find((b) => b.textContent === label)!.click();
  });
};
const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const heading = () => router.state.navigation.location?.pathname ?? router.state.location.pathname;
const overlay = () => container.querySelector("[data-pixel-transition]");

describe("pixel transition host", () => {
  it("covers the screen, navigates under the cover and clears after about 600 ms when the page is ready", async () => {
    motion(false);
    mount();
    await press("Enter");
    expect(overlay()?.getAttribute("data-pixel-transition")).toBe("enter");
    await advance(300);
    expect(heading()).toBe("/lab");
    releaseLab();
    await advance(500);
    expect(container.textContent).toContain("In the lab");
    await advance(400);
    expect(overlay()).toBeNull();
    expect(fakeCtx.fillRect).toHaveBeenCalled();
  });

  it("holds the cover until the next scene is ready, then finishes", async () => {
    motion(false);
    mount();
    await press("Enter");
    await advance(1500);
    expect(overlay()).not.toBeNull();
    releaseLab();
    await advance(1000);
    expect(overlay()).toBeNull();
  });

  it("plays the leaving version for leaving requests", async () => {
    motion(false);
    mount();
    await press("Leave");
    expect(overlay()?.getAttribute("data-pixel-transition")).toBe("leave");
  });

  it("ignores a second request while one is playing", async () => {
    motion(false);
    mount();
    await press("Enter");
    await press("Leave");
    expect(overlay()?.getAttribute("data-pixel-transition")).toBe("enter");
  });

  it("cross-fades in 200 ms under reduced motion, with no canvas", async () => {
    motion(true);
    mount();
    await press("Enter");
    expect(overlay()?.getAttribute("data-pixel-transition")).toBe("fade");
    expect(container.querySelector("canvas")).toBeNull();
    await advance(120);
    expect(heading()).toBe("/lab");
    await advance(200);
    releaseLab();
    await advance(300);
    expect(overlay()).toBeNull();
  });
});

describe("without a host", () => {
  it("falls back to a plain navigation and reports the request as unhandled", async () => {
    motion(false);
    mount(false);
    expect(requestPixelTransition({ kind: "enter", to: "/lab" })).toBe(false);
    await press("Enter");
    expect(router.state.location.pathname).toBe("/lab");
  });
});

describe("pixelEnterProps", () => {
  it("leaves every other link alone", () => {
    const props = { onClick: vi.fn() };
    expect(pixelEnterProps(props, "/community")).toBe(props);
  });

  it("starts the enter transition from the Pixel lab link and skips the old handler when it was taken", () => {
    const onClick = vi.fn();
    const seen: unknown[] = [];
    const take = (e: Event) => {
      e.preventDefault();
      seen.push((e as CustomEvent).detail);
    };
    window.addEventListener("dali:pixel-transition", take);
    window.history.replaceState(null, "", "/members?q=ada");
    const el = document.createElement("button");
    const click = pixelEnterProps({ onClick }, PIXEL_LAB_HREF).onClick!;
    click({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, currentTarget: el } as never);
    expect(seen).toEqual([expect.objectContaining({ kind: "enter", to: "/alumni/lab?next=%2Fmembers%3Fq%3Dada" })]);
    window.history.replaceState(null, "", "/");
    expect(onClick).not.toHaveBeenCalled();
    click({ button: 0, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, currentTarget: el } as never);
    expect(onClick).toHaveBeenCalledTimes(1);
    window.removeEventListener("dali:pixel-transition", take);
  });

  it("falls through to the shell's own click when no host is mounted", () => {
    const onClick = vi.fn();
    const click = pixelEnterProps({ onClick }, PIXEL_LAB_HREF).onClick!;
    click({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, currentTarget: document.createElement("button") } as never);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
