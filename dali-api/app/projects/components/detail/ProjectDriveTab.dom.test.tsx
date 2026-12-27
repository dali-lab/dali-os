// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom, typeInto } from "~/test-utils/render";
import { ProjectDriveTab } from "./ProjectDriveTab";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const press = async (testId: string) => {
  const el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
  await act(async () => (el.closest<HTMLElement>('[role="menuitem"]') ?? el).click());
  await settle();
};

type Call = { url: string; body: unknown };
let calls: Call[] = [];
const FOLDER = { type: "folder", id: "f9", title: "Research", parentFolderId: null, iconEmoji: null, updatedAt: new Date(0), href: "/documents/f9" };

const Opened = () => <p data-testid="opened">{useLocation().pathname}</p>;

async function mount({ reply, canEdit = true, items: start = [] }: { reply?: () => Response; canEdit?: boolean; items?: object[] } = {}) {
  vi.stubGlobal("CSS", { escape: (v: string) => v });
  Element.prototype.scrollIntoView = () => {};
  calls = [];
  const items = [...start];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        calls.push({ url, body: init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init.body)) });
      }
      if (url === "/api/forms") return Response.json({ ok: true, formId: "n1" });
      if (url === "/api/notebooks") return Response.json({ id: "n1" });
      if (url.startsWith("/api/page-templates?")) return Response.json({ templates: [] });
      if (url !== "/api/projects/p1/documents") return new Response("{}", { status: 404 });
      const res = reply?.() ?? Response.json({ id: "n1" });
      if (res.ok) items.push({ ...FOLDER, id: "n1", title: "New folder", href: "/documents/n1" });
      return res;
    }),
  );
  const Stub = createRoutesStub([
    {
      path: "/",
      loader: () => ({ items: [...items] }),
      Component: (({ loaderData }: { loaderData: { items: object[] } }) => (
        <ProjectDriveTab
          projectId="p1"
          projectDriveScope={{ id: "project:p1", label: "Atlas", iconEmoji: null, items: loaderData.items } as never}
          canEdit={canEdit}
          hasActivePartner={false}
        />
      )) as never,
    },
    { path: "*", Component: Opened },
  ]);
  const { container } = renderDom(
    <DialogProvider>
      <ToastProvider>
        <Stub initialEntries={["/"]} />
      </ToastProvider>
    </DialogProvider>,
  );
  await settle();
  return container;
}

const names = (page: HTMLElement) => [...page.querySelectorAll("input")].map((i) => i.value);
const opened = () => document.querySelector('[data-testid="opened"]')?.textContent;

afterEach(() => vi.unstubAllGlobals());

describe("New in a project's Drive tab", () => {
  it("offers what the main Drive offers, without the Core-only items", async () => {
    await mount();
    await press("drive-new-menu-p1");
    expect([...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent)).toEqual([
      "New document",
      "New folder",
      "New whiteboard",
      "New slide deck",
      "New notebook",
      "New form",
      "From template…",
      "Upload files",
    ]);
  });

  it.each([
    ["drive-new-doc-p1", "/api/projects/p1/documents", { title: "Untitled", kind: "FreeForm" }, "/documents/n1"],
    ["drive-new-whiteboard-p1", "/api/projects/p1/documents", { title: "Untitled whiteboard", kind: "Whiteboard" }, "/whiteboard/n1"],
    ["drive-new-notebook-p1", "/api/notebooks", { workspaceType: "Project", workspaceId: "p1" }, "/documents/n1"],
    ["drive-new-form", "/api/forms", { intent: "create-form", workspaceType: "Project", workspaceId: "p1" }, "/forms/edit/n1"],
  ])("%s creates in this project and opens", async (item, url, body, href) => {
    await mount();
    await press("drive-new-menu-p1");
    await press(item);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url, body });
    expect(opened()).toBe(href);
  });

  it("creates in the folder being viewed", async () => {
    const page = await mount({ items: [FOLDER] });
    const row = [...page.querySelectorAll<HTMLElement>("*")].filter((el) => el.textContent === "Research").at(-1)!;
    await act(async () => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    await settle();
    await press("drive-new-menu-p1");
    await press("drive-new-whiteboard-p1");
    expect(calls[0]!.body).toMatchObject({ kind: "Whiteboard", parentPageId: "f9" });
  });

  it("opens the template picker", async () => {
    await mount();
    await press("drive-new-menu-p1");
    await press("drive-new-template");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("From template");
  });

  it("greys New out without edit access", async () => {
    await mount({ canEdit: false });
    expect(document.querySelector('[data-testid="drive-new-menu-p1"]')).toBeNull();
    expect(document.querySelector('[data-testid="drive-new-menu-project:p1-disabled"]')).not.toBeNull();
  });

  it("shows a new folder with its name ready to type", async () => {
    const page = await mount();
    await press("drive-new-menu-p1");
    await press("drive-new-folder-p1");
    await settle();
    expect(names(page)).toContain("New folder");
  });

  it("says so when a folder can't be made", async () => {
    const page = await mount({ reply: () => new Response("{}", { status: 403 }) });
    await press("drive-new-menu-p1");
    await press("drive-new-folder-p1");
    expect(names(page)).not.toContain("New folder");
    expect(document.body.textContent).toContain("Couldn't create the folder");
  });
});

describe("a type filter in a project's Drive tab", () => {
  it("offers to clear a filter that matches nothing", async () => {
    window.localStorage.setItem("dali_drive_view", "list");
    const page = await mount({
      items: [
        { ...FOLDER, type: "doc", id: "d1", title: "Notes" },
        { ...FOLDER, type: "whiteboard", id: "w1", title: "Sketch", parentFolderId: "f9" },
      ],
    });
    const choose = async (label: string) => {
      const found = [...document.querySelectorAll<HTMLElement>("button, [role=option]")].filter((el) => el.textContent?.startsWith(label));
      await act(async () => found.at(-1)!.click());
      await settle();
    };
    await choose("Filter");
    await choose("Type");
    await choose("Whiteboard");
    expect(page.textContent).toContain("Nothing of that type here");
    await act(async () => [...page.querySelectorAll("button")].filter((b) => b.textContent === "Clear filters").at(-1)!.click());
    await settle();
    window.localStorage.clear();
    expect(page.textContent).not.toContain("Nothing of that type here");
    expect(page.textContent).toContain("Notes");
  });

  it("clears the filter along with a search that matches nothing", async () => {
    window.localStorage.setItem("dali_drive_view", "list");
    const page = await mount({
      items: [
        { ...FOLDER, type: "doc", id: "d1", title: "Notes" },
        { ...FOLDER, type: "whiteboard", id: "w1", title: "Sketch" },
      ],
    });
    const choose = async (label: string) => {
      const found = [...document.querySelectorAll<HTMLElement>("button, [role=option]")].filter((el) => el.textContent?.startsWith(label));
      await act(async () => found.at(-1)!.click());
      await settle();
    };
    await choose("Filter");
    await choose("Type");
    await choose("Whiteboard");
    expect(page.textContent).toContain("1 of 2");
    typeInto(page.querySelector<HTMLInputElement>('input[placeholder^="Search"]')!, "zzz");
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(page.textContent).not.toContain("1 of 2");
    await choose("Clear filters");
    window.localStorage.clear();
    expect(page.textContent).toContain("Notes");
    expect(page.textContent).toContain("Sketch");
  });
});
