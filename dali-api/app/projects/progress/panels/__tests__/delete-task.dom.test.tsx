// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter, useLoaderData, type DataStrategyFunctionArgs, type ShouldRevalidateFunctionArgs } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { TaskCardModel } from "~/projects/lib/task-board";
import { ProgressTab } from "../../ProgressTab";
import { boardData, defaultOptions, defaultTasks, q } from "../../__tests__/harness";

const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
actEnv.IS_REACT_ACT_ENVIRONMENT = true;

// The project page (routes/projects.$id.tsx) skips its loader when only the search changes; it can't be imported without its server code.
const shouldRevalidate = ({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  !formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search ? false : defaultShouldRevalidate;

const dataStrategy = async ({ matches }: DataStrategyFunctionArgs) =>
  Object.fromEntries(await Promise.all(matches.filter((m) => m.shouldLoad).map(async (m) => [m.route.id, await m.resolve()] as const)));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Board() {
  return (
    <FeatureFlagsProvider flags={{}}>
      <ToastProvider>
        <DialogProvider>
          <SidePanelSlotProvider>
            <ProgressTab
              data={boardData()}
              tasks={useLoaderData() as TaskCardModel[]}
              options={defaultOptions}
              canEdit
              currentUserId="u1"
              currentUserName="Ada"
              timeline={{ epics: [], terms: [] }}
            />
          </SidePanelSlotProvider>
        </DialogProvider>
      </ToastProvider>
    </FeatureFlagsProvider>
  );
}

it("takes a deleted task off the board and closes its panel", async () => {
  let rows = [...defaultTasks];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "DELETE") rows = rows.filter((t) => `/api/tasks/${t.id}` !== url);
      return { ok: true, status: 200, json: async () => (method === "GET" ? { comments: [] } : { ok: true }) } as Response;
    }),
  );
  const router = createMemoryRouter(
    [
      {
        id: "project",
        path: "/projects/:id",
        Component: Board,
        shouldRevalidate,
        loader: async () => {
          await wait(20);
          return rows;
        },
      },
    ],
    { initialEntries: ["/projects/p1?side=task:t1"], dataStrategy },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const step = async (el: HTMLElement) =>
    act(async () => {
      el.click();
      await wait(30);
    });
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await wait(80);
  });
  expect(container.textContent).toContain("Wire the thing");
  await step(q("[data-side-panel=task] [aria-label='More actions']")!);
  await step([...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent?.trim() === "Delete task")!);
  const confirm = [...document.querySelectorAll<HTMLElement>("[role=dialog] button, [role=alertdialog] button")].find((b) => b.textContent?.trim() === "Delete")!;
  // act() would hold the renders back and hide the order the router works in.
  actEnv.IS_REACT_ACT_ENVIRONMENT = false;
  confirm.click();
  await vi.waitFor(() => expect(router.state.location.search).not.toContain("side="));
  await vi.waitFor(() => expect(container.textContent).not.toContain("Wire the thing"), { timeout: 3000 });
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
});
