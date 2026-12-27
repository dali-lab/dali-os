// @vitest-environment jsdom
import { ToastProvider } from "~/components/ui/toast";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useRouteError } from "react-router";

vi.mock("~/lib/db.server");
vi.mock("~/components/dino/DinoGame", () => ({ DinoGame: () => null }));
vi.mock("~/components/NotificationBell", () => ({
  useAttentionFeed: () => ({ tasks: [], items: [], projectTasks: [], totals: undefined }),
}));
vi.mock("~/components/AttentionPanel", () => ({ TasksDrawer: () => null, attentionTotal: () => 0 }));
vi.mock("~/components/CommandPalette", () => ({ CommandPalette: () => null }));
const prompt = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock("~/components/TimeZonePrompt", () => ({
  TimeZonePrompt: (props: Record<string, unknown>) => {
    prompt.props = props;
    return null;
  },
}));

import ApplicantLayout, { ErrorBoundary } from "../applicant-layout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const shellData = {
  user: { email: "ada@example.edu", firstName: "Ada" },
  avatarUrl: null,
  flags: {},
  userTimeZone: "America/New_York",
  userTimeZoneIsExplicit: true,
  tzDismissedZone: "Europe/London",
  impersonating: false,
  impersonationWrites: false,
};

async function render(layoutLoaderFails: boolean) {
  const Boundary = () => createElement(ErrorBoundary as never, { error: useRouteError() });
  const router = createMemoryRouter([
    {
      id: "routes/applicant-layout",
      path: "/",
      loader: () => {
        if (layoutLoaderFails) throw new Response(null, { status: 500 });
        return shellData;
      },
      ErrorBoundary: Boundary,
      children: [
        {
          index: true,
          loader: () => {
            throw new Response(null, { status: 404 });
          },
          Component: () => null,
        },
      ],
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(ToastProvider, null, createElement(RouterProvider, { router }))));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("applicant layout error boundary", () => {
  it("keeps the portal navigation when the shell loaded", async () => {
    await render(false);
    expect(container.textContent).toContain("Page not found");
    expect(container.textContent).toContain("My applications");
    expect(container.textContent).toContain("Education");
  });

  it("falls back to a bare bar when the shell itself failed", async () => {
    await render(true);
    expect(container.textContent).toContain("Something went wrong");
    expect(container.textContent).not.toContain("My applications");
  });
});

describe("applicant layout", () => {
  it("offers the time zone prompt with the stored zone", async () => {
    const router = createMemoryRouter(
      [{ id: "routes/applicant-layout", path: "/", loader: () => shellData, Component: ApplicantLayout as never }],
      { hydrationData: { loaderData: { "routes/applicant-layout": shellData } } },
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(ToastProvider, null, createElement(RouterProvider, { router }))));
    expect(prompt.props).toEqual({
      userTimeZone: "America/New_York",
      userTimeZoneIsExplicit: true,
      dismissedZone: "Europe/London",
    });
  });
});
