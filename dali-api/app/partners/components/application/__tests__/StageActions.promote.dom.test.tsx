// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { getButton, renderDom } from "~/test-utils/render";
import { StageActions } from "../StageActions";

afterEach(() => vi.unstubAllGlobals());

async function promote(respond: () => Response) {
  vi.stubGlobal("fetch", vi.fn(async () => respond()));
  const application = { id: "a1", stage: "Accepted" as const, resultingProjectId: null, continuesProject: null };
  const router = createMemoryRouter([
    { path: "/", Component: () => <StageActions application={application} canEdit onOpenSchedule={() => {}} onChanged={() => {}} /> },
    { path: "/projects/:id", Component: () => <p>The project</p> },
  ]);
  renderDom(<DialogProvider><RouterProvider router={router} /></DialogProvider>);
  await act(async () => getButton(document.body, "Create project").click());
  await act(async () => getButton(document.body, "Create").click());
  return router;
}

it("opens the new project", async () => {
  const router = await promote(() => Response.json({ ok: true, url: "/projects/p1" }));
  expect(router.state.location.pathname).toBe("/projects/p1");
});

it("stays and says why when no project was made", async () => {
  const router = await promote(() => Response.json({ error: "Pick at least one target term before reopening the project." }, { status: 400 }));
  expect(router.state.location.pathname).toBe("/");
  expect(document.body.textContent).toContain("Pick at least one target term");
});

it("does not take the application's own page for a new project", async () => {
  const router = await promote(() => new Response("<!DOCTYPE html>", { headers: { "content-type": "text/html" } }));
  expect(router.state.location.pathname).toBe("/");
  expect(document.querySelector(".text-destructive")?.textContent).toBeTruthy();
});
