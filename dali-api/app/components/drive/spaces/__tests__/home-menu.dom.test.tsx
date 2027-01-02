// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeMenuProvider, homeDriveItem, locateHomeItem, showInDriveHref } from "../home-menu";
import { HomePanel } from "../HomePanel";
import { FULL_CAN, NO_CAN } from "~/drive/lib/item-can";
import type { HomeData, HomeItem, HomePlace } from "~/drive/lib/space-ui";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/sharing/ShareDialog", () => ({
  ShareDialog: ({ target, onChanged, onClose }: { target: object; onChanged: () => void; onClose: () => void }) => (
    <div data-testid="share" data-target={JSON.stringify(target)}>
      <button type="button" data-testid="share-change" onClick={onChanged} />
      <button type="button" data-testid="share-close" onClick={onClose} />
    </div>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const place = (over: Partial<HomePlace> = {}): HomePlace => ({ scope: "lab", parentFolderId: null, can: FULL_CAN, favorited: false, ...over });
const item = (id: string, over: Partial<HomeItem> = {}): HomeItem => ({
  id, kind: "doc", title: `Title ${id}`, href: `/documents/${id}`, spaceLabel: "Lab", at: "2026-12-01T00:00:00Z", place: place(), ...over,
});

let container: HTMLDivElement;
let root: Root;
let where = "";
let homeData: HomeData;
let rows: HomeItem[] = [];
const fns = { rename: vi.fn(), remove: vi.fn(), move: vi.fn(), copy: vi.fn(), favorite: vi.fn(), changed: vi.fn(), prompt: vi.fn(), ensure: vi.fn(), open: vi.fn() };

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
  fns.ensure.mockResolvedValue(new Map());
  homeData = { meetings: [], recents: [], starred: [] };
  rows = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes("home-search") ? { rows } : homeData))));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const menuRows = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
const labels = () => menuRows().map((r) => r.textContent);
const press = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const pick = async (label: string) => {
  await press(menuRows().find((r) => r.textContent === label));
  await flush();
  await flush();
};
const dots = (id: string) => press(q(`drive-item-actions-${id}`));

async function mount(props: { hidden?: ReadonlySet<string>; onRefreshing?: (on: boolean) => void } = {}, url = "/drive") {
  const Page = () => {
    const l = useLocation();
    where = l.pathname + l.search;
    return (
      <HomeMenuProvider
        scopeActions={(id) => (id === "shared" ? undefined : ({ rename: fns.rename, remove: fns.remove } as never))}
        ensure={fns.ensure}
        requestMove={fns.move}
        requestCopy={fns.copy}
        onToggleFavorite={fns.favorite}
        onChanged={fns.changed}
        dialog={{ prompt: fns.prompt } as never}
        toast={{} as never}
      >
        <HomePanel spaces={[]} onOpen={fns.open} {...props} />
      </HomeMenuProvider>
    );
  };
  const Stub = createRoutesStub([{ path: "*", Component: Page }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<Stub initialEntries={[url]} />));
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
}

const PAGE_MENU = ["Open", "Add to favorites", "Share…", "Show in Drive", "Copy to…", "Rename", "Move to…", "Delete"];

describe("the menu on Home", () => {
  it.each([
    ["a Recent card", () => (homeData.recents = [item("a")]), "/drive", "home-recent-a"],
    ["a Favorites row", () => (homeData.starred = [item("a")]), "/drive", "home-favorite-a"],
    ["a search result", () => (rows = [item("a")]), "/drive?q=title", "home-result-a"],
  ])("opens from ⋯ and from a right-click on %s", async (_name, seed, url, testid) => {
    seed();
    await mount({}, url);
    await dots("a");
    const beside = labels().filter((l) => l !== "Open to the side⌥ click");
    expect(beside).toEqual(PAGE_MENU);
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await flush();
    await act(async () => void q(testid)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    expect(labels().filter((l) => l !== "Open to the side⌥ click")).toEqual(PAGE_MENU);
    expect(fns.open).not.toHaveBeenCalled();
  });

  it("offers a file its download and no favorite, and a folder no Show in Drive", async () => {
    homeData.recents = [item("f", { kind: "file", title: "a.pdf" })];
    homeData.starred = [item("d", { kind: "folder" })];
    await mount();
    await dots("f");
    expect(labels()).toContain("Download");
    expect(labels().join()).not.toContain("favorites");
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await flush();
    await dots("d");
    expect(labels()).not.toContain("Show in Drive");
  });

  it("turns off what the viewer can't do, and leaves out Share", async () => {
    homeData.recents = [item("a", { place: place({ can: NO_CAN }) })];
    await mount();
    await dots("a");
    expect(labels()).not.toContain("Share…");
    const off = menuRows().filter((r) => r.getAttribute("aria-disabled") === "true" || (r as HTMLButtonElement).disabled).map((r) => r.textContent);
    expect(off).toEqual(["Rename", "Move to…", "Delete"]);
  });

  it("offers no changes on someone else's shared note", async () => {
    homeData.recents = [item("a", { place: place({ scope: "shared", can: { ...FULL_CAN, share: false } }) })];
    await mount();
    await dots("a");
    expect(labels().filter((l) => ["Rename", "Move to…", "Delete"].includes(l!))).toEqual([]);
    expect(labels()).toContain("Copy to…");
  });

  it("removes a favorite from its own menu", async () => {
    homeData.starred = [item("a", { place: place({ favorited: true }) })];
    await mount();
    await dots("a");
    await pick("Remove from favorites");
    expect(fns.favorite.mock.calls[0]![0]).toMatchObject({ id: "a", favorited: true });
  });

  it("renames after asking for the name, and not when it is cancelled", async () => {
    homeData.recents = [item("a")];
    await mount();
    fns.prompt.mockResolvedValueOnce(null).mockResolvedValueOnce("New name");
    await dots("a");
    await pick("Rename");
    expect(fns.rename).not.toHaveBeenCalled();
    await dots("a");
    await pick("Rename");
    expect(fns.prompt.mock.calls[0]![0]).toMatchObject({ defaultValue: "Title a" });
    expect(fns.rename).toHaveBeenCalledWith(expect.objectContaining({ id: "a", type: "doc" }), "New name");
  });

  it("deletes, and moves and copies from the drive that lists the item", async () => {
    homeData.recents = [item("a", { place: place({ scope: "projects", parentFolderId: "p1" }) })];
    const listed = { id: "a", type: "doc", title: "Title a", parentFolderId: "deep" };
    fns.ensure.mockResolvedValue(new Map([["projects", { items: [] }], ["projects-all", { items: [listed] }]]));
    await mount();
    await dots("a");
    await pick("Delete");
    expect(fns.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    await dots("a");
    await pick("Move to…");
    expect(fns.move).toHaveBeenCalledWith("projects-all", listed);
    await dots("a");
    await pick("Copy to…");
    expect(fns.copy).toHaveBeenCalledWith("projects-all", listed);
  });

  it("shares in place and reloads only when sharing changed", async () => {
    homeData.recents = [item("a", { place: place({ scope: "core" }) })];
    await mount();
    await dots("a");
    await pick("Share…");
    expect(JSON.parse(q("share")!.dataset.target!)).toEqual({ kind: "page", id: "a", title: "Title a", workspaceType: "Core" });
    await press(q("share-close"));
    expect(q("share")).toBeNull();
    expect(fns.changed).not.toHaveBeenCalled();
    await dots("a");
    await pick("Share…");
    await press(q("share-change"));
    await press(q("share-close"));
    expect(fns.changed).toHaveBeenCalledTimes(1);
  });

  it("goes to where the item is", async () => {
    homeData.recents = [item("a")];
    await mount();
    await dots("a");
    await pick("Show in Drive");
    expect(where).toBe("/drive/reveal/a");
  });

  it("takes an item off the page while it is being deleted", async () => {
    homeData.recents = [item("a"), item("b")];
    homeData.starred = [item("a")];
    await mount({ hidden: new Set(["a"]) });
    expect(q("home-recent-a")).toBeNull();
    expect(q("home-favorite-a")).toBeNull();
    expect(q("home-recent-b")).not.toBeNull();
  });

  it("says it stopped refreshing when it is left before Home loads", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const onRefreshing = vi.fn();
    await mount({ onRefreshing });
    expect(onRefreshing).toHaveBeenLastCalledWith(true);
    await act(async () => root.render(null));
    expect(onRefreshing).toHaveBeenLastCalledWith(false);
  });

  it("gives an item with no place no menu", async () => {
    homeData.recents = [item("a", { place: undefined })];
    await mount();
    expect(q("home-recent-a")).not.toBeNull();
    expect(q("drive-item-actions-a")).toBeNull();
  });

  it("shows four cards on a phone", async () => {
    homeData.recents = ["a", "b", "c", "d", "e"].map((id) => item(id));
    await mount();
    expect(q("home-recent-a")!.parentElement!.className).toContain("max-sm:[&>*:nth-child(n+5)]:hidden");
  });
});

describe("where a Home item is in Drive", () => {
  it("selects a file in its folder, in any term for a project", () => {
    const file = (p: HomePlace) => showInDriveHref(homeDriveItem(item("f", { kind: "file" }), p), p);
    expect(file(place({ parentFolderId: "x" }))).toBe("/drive?scope=lab&folder=x&select=f");
    expect(file(place({ scope: "projects", parentFolderId: "p1" }))).toBe("/drive?scope=projects&folder=p1&select=f&term=all");
  });

  it("falls back to its own space when no loaded drive lists it", async () => {
    const it_ = homeDriveItem(item("a"), place());
    expect(await locateHomeItem(it_, place(), async () => new Map())).toEqual({ scopeId: "lab", item: it_ });
  });

  it("keeps what kind of document it is, which decides whether it can be copied", () => {
    expect(homeDriveItem(item("a", { notebook: true }), place())).toMatchObject({ type: "doc", isNotebook: true });
    expect(homeDriveItem(item("a", { kind: "slides" }), place())).toMatchObject({ type: "doc", isSlides: true });
    expect(homeDriveItem(item("a", { kind: "form" }), place()).type).toBe("form");
  });
});
