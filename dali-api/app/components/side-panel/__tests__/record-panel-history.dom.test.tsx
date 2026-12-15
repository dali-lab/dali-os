// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { useRecordPanel } from "../use-side-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let api: ReturnType<typeof useRecordPanel>;

function Probe() {
  api = useRecordPanel("response");
  return null;
}

function narrow(matches: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: matches && q.includes("1023"), addEventListener() {}, removeEventListener() {} }));
}

async function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter([{ path: "/", element: createElement(Probe) }], { initialEntries: ["/"] });
  await act(async () => root.render(createElement(RouterProvider, { router })));
  return router;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("useRecordPanel history", () => {
  it("below lg, opening pushes once and stepping replaces, so Back closes the panel", async () => {
    narrow(true);
    const router = await mount();
    await act(async () => api.open("r1"));
    expect(router.state.historyAction).toBe("PUSH");
    await act(async () => api.open("r2"));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.search).toBe("?side=response%3Ar2");
    await act(async () => router.navigate(-1));
    expect(router.state.location.search).toBe("");
  });

  it("on wide screens, opening replaces", async () => {
    narrow(false);
    const router = await mount();
    await act(async () => api.open("r1"));
    expect(router.state.historyAction).toBe("REPLACE");
  });
});
