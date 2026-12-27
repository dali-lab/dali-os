// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ getOpenCycles: vi.fn() }));
vi.mock("~/hiring/lib/core-hiring.server", () => ({ isCoreCycleEligible: vi.fn() }));
vi.mock("~/core/lib/taskboard.server", () => ({ loadCoreTaskboard: vi.fn() }));
vi.mock("~/projects/lib/progress-board.server", () => ({ loadProgressBoardData: vi.fn() }));
vi.mock("~/core/components/taskboard/WeekBanner", () => ({ WeekBanner: () => null }));
vi.mock("~/core/lib/this-week.server", () => ({ loadThisWeek: vi.fn() }));
vi.mock("~/projects/progress/ProgressTab", () => ({ ProgressTab: () => <div data-testid="progress-tab" /> }));

import CoreTaskboardPage from "~/core/routes/core.hub";

let container: HTMLDivElement;
let root: Root;

async function render(progress: unknown) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        Component: CoreTaskboardPage,
        loader: () => ({ projectId: "core1", tasks: [], options: {}, progress, currentUserId: "u1", currentUserName: "Ada" }),
      },
    ],
    { initialEntries: ["/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <RouterProvider router={router} />,
    );
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("Core taskboard page", () => {
  it("renders the progress tab with no flag involved", async () => {
    await render({ boardKind: "CoreBoard" });
    expect(container.querySelector("[data-testid=progress-tab]")).not.toBeNull();
  });

  it("renders no board when the server sent no progress data", async () => {
    await render(null);
    expect(container.querySelector("[data-testid=progress-tab]")).toBeNull();
  });
});
