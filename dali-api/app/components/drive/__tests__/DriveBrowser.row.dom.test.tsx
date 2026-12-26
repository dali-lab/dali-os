// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DriveBrowser, type DriveBrowserProps } from "~/components/drive/DriveBrowser";
import { typeInto } from "~/test-utils/render";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scope: DriveTreeScope = {
  id: "lab",
  label: "Lab-wide",
  iconEmoji: null,
  items: [
    { type: "doc", id: "d1", title: "Doc d1", parentFolderId: null, iconEmoji: null, updatedAt: new Date(0), href: "/documents/d1" },
  ],
};

let container: HTMLDivElement;
let root: Root;
const onSearchChange = vi.fn();

async function mount(props: Partial<DriveBrowserProps> = {}) {
  const browser = createElement(DriveBrowser, {
    scopes: [scope],
    currentScopeId: "lab",
    currentFolderId: null,
    typeFilter: "all",
    search: "",
    onSearchChange,
    onNavigate: vi.fn(),
    onOpenItem: vi.fn(),
    onMove: vi.fn(),
    getScopeActions: () => ({ onRename: vi.fn(), onRequestMove: vi.fn(), onDelete: vi.fn() }),
    embeddedScopeId: "lab",
    newMenu: createElement("button", { type: "button", "data-testid": "the-new-menu" }, "New"),
    ...props,
  });
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(ToastProvider, null, createElement(DialogProvider, null, browser)) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const q = (sel: string) => container.querySelector<HTMLElement>(sel);

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  window.localStorage.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("DriveBrowser toolbar", () => {
  it("puts the search first in the row, then the view switch and New after it", async () => {
    await mount();
    const row = q("[data-slot='filter-bar']")!;
    const order = [...row.querySelectorAll("[data-testid]")].map((el) => el.getAttribute("data-testid"));
    expect(order).toEqual(["drive-search", "drive-view-columns", "drive-view-list", "drive-view-grid", "the-new-menu"]);
    expect(container.querySelectorAll("input")).toHaveLength(1);
  });

  it("changes the view and the search from the row", async () => {
    await mount();
    await act(async () => q('[data-testid="drive-view-list"]')!.click());
    expect(q('[data-testid="drive-view-list"]')!.getAttribute("aria-checked")).toBe("true");
    expect(q('[data-testid="drive-columns"]')).toBeNull();
    typeInto(q('[data-testid="drive-search"]') as HTMLInputElement, "plan");
    expect(onSearchChange).toHaveBeenCalledWith("plan");
  });

  it("leaves the view switch out while a search is showing results", async () => {
    await mount({ search: "plan" });
    expect(q('[data-testid="drive-view-list"]')).toBeNull();
    expect(q('[data-testid="drive-search"]')).not.toBeNull();
    expect(container.textContent).toContain("No files match");
  });

  it("hands the same parts to a page that draws its own row", async () => {
    await mount({ filterControl: ({ search, end }) => createElement("div", { "data-testid": "own-row" }, search.placeholder, end) });
    expect(q('[data-testid="own-row"]')!.textContent).toContain("Search files");
    expect(q('[data-testid="own-row"] [data-testid="the-new-menu"]')).not.toBeNull();
    expect(q("[data-slot='filter-bar']")).toBeNull();
  });

  it("says who a space is for in place of the trail, and shows the trail again in a search", async () => {
    const placeLine = createElement("span", { "data-testid": "line" }, "Everyone in the lab");
    await mount({ placeLine });
    expect(q('[data-testid="line"]')).not.toBeNull();
    expect(q('[data-testid="drive-breadcrumb"]')).toBeNull();
    act(() => root.unmount());
    container.remove();
    await mount({ placeLine, search: "plan" });
    expect(q('[data-testid="line"]')).toBeNull();
    expect(q('[data-testid="drive-breadcrumb"]')).not.toBeNull();
  });
});
