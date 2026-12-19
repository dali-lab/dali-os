// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { useUserTimeZone } from "../useUserTimeZone";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function Zone() {
  return createElement("span", null, useUserTimeZone());
}

async function renderUnder(layoutId: string | null, userTimeZone?: string) {
  const leaf = { index: true, Component: Zone };
  const routes = layoutId
    ? [{ id: layoutId, path: "/", loader: () => ({ userTimeZone }), Component: Outlet, children: [leaf] }]
    : [{ path: "/", children: [leaf] }];
  const router = createMemoryRouter(routes, {
    hydrationData: layoutId ? { loaderData: { [layoutId]: { userTimeZone } } } : undefined,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(RouterProvider, { router })));
  return container.textContent;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("useUserTimeZone", () => {
  it("reads the member shell's zone", async () => {
    expect(await renderUnder("routes/layout", "America/Los_Angeles")).toBe("America/Los_Angeles");
  });

  it("reads the portal shell's zone", async () => {
    expect(await renderUnder("routes/applicant-layout", "Europe/London")).toBe("Europe/London");
  });

  it("falls back to the lab zone outside both shells", async () => {
    expect(await renderUnder(null)).toBe("America/New_York");
  });
});
