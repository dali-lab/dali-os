// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const submit = vi.fn();
const navigate = vi.fn();
const dialog = { prompt: vi.fn(), confirm: vi.fn() };
vi.mock("react-router", () => ({
  useFetcher: () => ({ submit, state: "idle", data: undefined }),
  useNavigate: () => navigate,
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => dialog }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { GalleryAlbumHeader, validAlbumTitle } from "../GalleryAlbumHeader";
import type { AlbumHeader } from "~/community/lib/gallery-albums.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const album: AlbumHeader = {
  id: "a1",
  title: "Technigala 26F",
  count: 117,
  hiddenCount: 0,
  date: "2026-11-17T15:00:00.000Z",
  coverPostId: null,
  createdById: "u1",
  canManage: false,
  contributorCount: 1,
  contributors: [{ id: "u1", name: "Sean Hughes" }],
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  submit.mockReset();
  dialog.prompt.mockReset();
  dialog.confirm.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (a: Partial<AlbumHeader> = {}, onSlideshow = () => {}) =>
  act(() => root.render(<GalleryAlbumHeader album={{ ...album, ...a }} photos={[]} onSlideshow={onSlideshow} />));
const text = (t: string) => [...container.querySelectorAll("button, a")].find((b) => b.textContent?.trim() === t);

describe("GalleryAlbumHeader", () => {
  it("shows the title and meta, with a plain download link and a slideshow button", () => {
    const onSlideshow = vi.fn();
    render({}, onSlideshow);
    expect(container.querySelector("h1")!.textContent).toBe("Technigala 26F");
    expect(container.textContent).toContain("117 photos");
    expect(container.textContent).toContain("Sean Hughes");
    expect(container.textContent).not.toContain("hidden");
    expect(text("Download all")!.getAttribute("href")).toBe("/community/gallery/albums/a1/download");
    act(() => (text("Slideshow") as HTMLButtonElement).click());
    expect(onSlideshow).toHaveBeenCalledOnce();
  });

  it("disables Download all rather than linking to a 404 when no photo is visible", () => {
    render({ count: 0 });
    expect(container.querySelector("a")).toBeNull();
    const button = text("Download all") as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    expect(button.disabled).toBe(true);
  });

  it("shows the hidden count when there is one", () => {
    render({ hiddenCount: 2 });
    expect(container.textContent).toContain("117 photos · 2 hidden");
  });

  it("shows the overflow menu only to people who can manage the album", () => {
    render({ canManage: false });
    expect(container.querySelector('[aria-label="Album actions"]')).toBeNull();
    render({ canManage: true });
    expect(container.querySelector('[aria-label="Album actions"]')).not.toBeNull();
  });

  it("validates titles at 1 to 80 characters", () => {
    expect(validAlbumTitle("Kickoff")).toBeNull();
    expect(validAlbumTitle("   ")).not.toBeNull();
    expect(validAlbumTitle("x".repeat(81))).not.toBeNull();
  });

  it.each([
    [0, "This album has no photos to choose from."],
    [117, "No photos match your search"],
  ])("says why Change cover is empty with %i photos in the album", async (count, said) => {
    render({ canManage: true, count });
    await act(async () => container.querySelector<HTMLElement>("button[aria-haspopup='menu']")!.click());
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((m) => m.textContent?.startsWith("Change cover"))!.click());
    expect(document.body.textContent).toContain(said);
  });
});
