// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const submit = vi.fn();
const navigate = vi.fn();
const prompt = vi.fn();
const fetcher = { state: "idle", data: undefined as { ok: boolean; error?: string } | undefined };
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-router", () => ({
  useFetcher: () => ({ submit, ...fetcher }),
  useNavigate: () => navigate,
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ prompt, confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/Modal", () => ({
  ModalCancel: ({ onCancel, children = "Cancel" }: { onCancel: () => void; children?: React.ReactNode }) => (
    <button type="button" onClick={onCancel}>{children}</button>
  ),
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ModalHeader: ({ title }: { title: string }) => <h2>{title}</h2>,
}));
vi.mock("~/components/ui/floating", () => {
  const Menu = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  Menu.Item = ({ children, onSelect }: { children: React.ReactNode; onSelect: () => void }) => (
    <button type="button" onClick={onSelect}>
      {children}
    </button>
  );
  Menu.LinkItem = ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>;
  return { Menu };
});
vi.mock("../AlbumCombobox", () => ({
  AlbumCombobox: ({ onChange }: { onChange: (v: { id?: string; title: string }) => void }) => (
    <div>
      <button type="button" onClick={() => onChange({ title: "Brand new" })}>
        pick new
      </button>
      <button type="button" onClick={() => onChange({ id: "a2", title: "Other" })}>
        pick other
      </button>
      <button type="button" onClick={() => onChange({ id: "a1", title: "Current" })}>
        pick current
      </button>
    </div>
  ),
}));

import { GalleryPostMenu, MoveToAlbumDialog } from "../GalleryPostMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  submit.mockReset();
  navigate.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  prompt.mockReset();
  fetcher.state = "idle";
  fetcher.data = undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === t) as HTMLButtonElement | undefined;
const click = (t: string) => act(() => button(t)!.click());

describe("MoveToAlbumDialog", () => {
  const onMove = vi.fn();
  const mount = (current: { id: string; title: string } | null) => {
    onMove.mockReset();
    act(() => root.render(<MoveToAlbumDialog current={current} onMove={onMove} onClose={() => {}} />));
  };

  it("enables Move for a new album name on a post that has no album", () => {
    mount(null);
    expect(button("Move")!.disabled).toBe(true);
    click("pick new");
    expect(button("Move")!.disabled).toBe(false);
    click("Move");
    expect(onMove).toHaveBeenCalledWith({ title: "Brand new" });
  });

  it("enables Move for a different existing album and not for the current one", () => {
    mount({ id: "a1", title: "Current" });
    expect(button("Move")!.disabled).toBe(true);
    click("pick other");
    expect(button("Move")!.disabled).toBe(false);
    click("pick current");
    expect(button("Move")!.disabled).toBe(true);
    click("pick other");
    click("Move");
    expect(onMove).toHaveBeenCalledWith({ id: "a2", title: "Other" });
  });

  it("enables Move for a new name on a post that already has an album", () => {
    mount({ id: "a1", title: "Current" });
    click("pick new");
    expect(button("Move")!.disabled).toBe(false);
  });
});

describe("GalleryPostMenu remove from album", () => {
  const base = { id: "p1", mine: false, hidden: false, canModerate: false, albumId: "a1", albumTitle: "Current" };
  const render = (over: object) => act(() => root.render(<GalleryPostMenu post={{ ...base, ...over }} />));

  it("shows it when the server says the viewer can remove the post, and submits the remove", () => {
    render({ canRemoveFromAlbum: true });
    click("Remove from album");
    expect(submit).toHaveBeenCalledWith({ postId: "p1", intent: "move-to-album" }, expect.anything());
  });

  it("hides it from someone who can't, and when the post has no album", () => {
    render({ canRemoveFromAlbum: false });
    expect(button("Remove from album")).toBeUndefined();
    render({ canRemoveFromAlbum: true, albumId: null, albumTitle: null });
    expect(button("Remove from album")).toBeUndefined();
  });

  it("keeps Move to album for the poster only", () => {
    render({ mine: false, canRemoveFromAlbum: true });
    expect(button("Move to album")).toBeUndefined();
    render({ mine: true, canRemoveFromAlbum: true });
    expect(button("Move to album")).toBeDefined();
  });
});

describe("GalleryPostMenu more like this", () => {
  const base = { id: "p1", mine: false, hidden: false, canModerate: false };
  const link = () => [...container.querySelectorAll("a")].find((a) => a.textContent === "More like this");

  it("links a tile to the post page's similar section, ahead of Copy link", () => {
    act(() => root.render(<GalleryPostMenu post={base} similar />));
    expect(link()?.getAttribute("href")).toBe("/community/gallery/p1#similar");
    const labels = [...container.querySelectorAll("a, button")].map((el) => el.textContent?.trim());
    expect(labels.indexOf("More like this")).toBeLessThan(labels.indexOf("Copy link"));
  });

  it("leaves it off the post page's own menu", () => {
    act(() => root.render(<GalleryPostMenu post={base} />));
    expect(link()).toBeUndefined();
  });
});

describe("GalleryPostMenu report", () => {
  const base = { id: "p1", mine: false, hidden: false, canModerate: false };

  it("tells a member the post stops showing for them, then submits the report", async () => {
    prompt.mockResolvedValue("spam");
    act(() => root.render(<GalleryPostMenu post={base} />));
    await act(async () => button("Report")!.click());
    expect(prompt.mock.calls[0][0].description).toContain("stops showing for you right away");
    expect(submit).toHaveBeenCalledWith({ postId: "p1", intent: "report", reason: "spam" }, expect.anything());
  });

  it("leaves the post page once a member's report lands", async () => {
    prompt.mockResolvedValue("");
    act(() => root.render(<GalleryPostMenu post={base} leaveOnDelete />));
    await act(async () => button("Report")!.click());
    fetcher.data = { ok: true };
    act(() => root.render(<GalleryPostMenu post={{ ...base }} leaveOnDelete />));
    expect(navigate).toHaveBeenCalledWith("/community/gallery", { replace: true });
  });

  it("keeps Core on the post page, since Core still sees it", async () => {
    prompt.mockResolvedValue("");
    const core = { ...base, canModerate: true };
    act(() => root.render(<GalleryPostMenu post={core} leaveOnDelete />));
    await act(async () => button("Report")!.click());
    expect(prompt.mock.calls[0][0].description).not.toContain("for you");
    fetcher.data = { ok: true };
    act(() => root.render(<GalleryPostMenu post={{ ...core }} leaveOnDelete />));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("thanks the reporter only once the report lands", async () => {
    prompt.mockResolvedValue("");
    act(() => root.render(<GalleryPostMenu post={base} />));
    await act(async () => button("Report")!.click());
    expect(toast.success).not.toHaveBeenCalled();
    fetcher.data = { ok: true };
    act(() => root.render(<GalleryPostMenu post={{ ...base }} />));
    expect(toast.success).toHaveBeenCalledWith("Reported. Thanks for letting us know.");
  });

  it("says a refused report didn't go through, and stays on the page", async () => {
    prompt.mockResolvedValue("");
    act(() => root.render(<GalleryPostMenu post={base} leaveOnDelete />));
    await act(async () => button("Report")!.click());
    fetcher.data = { ok: false };
    act(() => root.render(<GalleryPostMenu post={{ ...base }} leaveOnDelete />));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't do that. Try again.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("does nothing when the prompt is cancelled", async () => {
    prompt.mockResolvedValue(null);
    act(() => root.render(<GalleryPostMenu post={base} leaveOnDelete />));
    await act(async () => button("Report")!.click());
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("GalleryPostMenu download", () => {
  it("saves the original through the download route", () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, assign } });
    act(() => root.render(<GalleryPostMenu post={{ id: "p1", mine: false, hidden: false, canModerate: false }} />));
    click("Download");
    expect(assign).toHaveBeenCalledWith("/community/gallery/p1/download");
    Object.defineProperty(window, "location", { configurable: true, value: original });
  });
});
