// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/lib/lab-viewer.server", () => ({ requireLabViewer: vi.fn() }));
vi.mock("~/drive/lib/drive-templates.server", () => ({ loadTemplates: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/drive/lib/space-data.server", () => ({ loadSpacesColumn: vi.fn() }));
vi.mock("~/components/drive/spaces/SpacesFrame", () => ({ SpacesFrame: ({ children }: { children: React.ReactNode }) => children }));

import DriveTemplates from "../drive.templates";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

async function useTemplate(post: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(post));
  const template = { id: "t1", kind: "page", name: "Kickoff", description: null, iconEmoji: null, action: "createDoc", useHref: "", editHref: null };
  const Stub = createRoutesStub([
    { path: "/drive/templates", Component: DriveTemplates, loader: () => ({ templates: { items: [template] }, userId: "u1", spaces: {} }) },
  ]);
  renderDom(<Stub initialEntries={["/drive/templates"]} />);
  await settle();
  const use = [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.includes("Kickoff") || b.textContent?.startsWith("Use"))!;
  await act(async () => use.click());
  await settle();
}

it("shows the server's reason when a document can't be made", async () => {
  await useTemplate(async () => Response.json({ error: "Permission denied" }, { status: 403 }));
  expect(toast.error).toHaveBeenCalledWith("Permission denied");
});

it("says so when the connection drops", async () => {
  await useTemplate(async () => Promise.reject(new TypeError("Failed to fetch")));
  expect(toast.error).toHaveBeenCalledWith("Couldn't create the document");
});
