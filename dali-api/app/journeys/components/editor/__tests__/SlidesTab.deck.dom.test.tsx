// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { JourneyModule } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.fn();
const toast = { info: vi.fn(), success: vi.fn(), error: vi.fn() };

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm, prompt: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("../FullscreenEditor", () => ({ FullscreenEditor: () => null }));
vi.mock("~/components/slides/editor/SlideEditorWorkspace", () => ({ SlideEditorWorkspace: () => null }));
vi.mock("~/components/slides/SlideViewer", () => ({ SlideViewer: () => null }));
vi.mock("~/components/slides/SlideCanvas", () => ({ SlideCanvas: () => null }));
vi.mock("../DeckPicker", () => ({
  DeckPicker: ({ open, onPick }: { open: boolean; onPick: (d: { id: string; title: string; updatedAt: string }) => void }) =>
    open ? (
      <button type="button" data-testid="pick" onClick={() => onPick({ id: "deck-9", title: "Picked deck", updatedAt: "" })}>
        pick
      </button>
    ) : null,
}));

import { NEW_DECK_URL, SlidesTab } from "../SlidesTab";
import { createSlide } from "~/journeys/lib/journey-edit";
import { mod } from "~/journeys/lib/__tests__/fixtures";

let container: HTMLDivElement;
let root: Root;
let current: JourneyModule;

function Harness({ initial }: { initial: JourneyModule }) {
  const [m, setM] = useState(initial);
  current = m;
  return <SlidesTab module={m} onChange={(fn) => setM((prev) => fn(prev))} />;
}

async function mount(initial: JourneyModule) {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Harness initial={initial} />));
}

const byText = (re: RegExp) =>
  Array.from(document.body.querySelectorAll<HTMLElement>("button, a, [role='menuitem']")).find((b) => re.test(b.textContent ?? ""));
const click = async (el: HTMLElement | undefined) => {
  await act(async () => el!.click());
  await act(async () => {});
};
const openMenuItem = async (re: RegExp) => {
  await click(byText(/^Add slides/));
  await click(byText(re));
};
const pick = () => click(document.body.querySelector<HTMLElement>('[data-testid="pick"]')!);
const empty = () => mod("a", [], { title: "Git basics", slides: undefined });

beforeEach(() => {
  vi.resetAllMocks();
  confirm.mockResolvedValue(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("SlidesTab with a Drive deck", () => {
  it("links a deck picked from Drive", async () => {
    await mount(empty());
    await openMenuItem(/^Use a Drive deck$/);
    await pick();
    expect(current.deck).toEqual({ pageId: "deck-9", title: "Picked deck" });
    expect(confirm).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Picked deck");
    expect(byText(/Open in Drive/)!.getAttribute("href")).toBe("/slides/deck-9");
  });

  it("asks before replacing slides built here, and keeps them if you cancel", async () => {
    const slides = [createSlide("title", "Hi"), createSlide("content")];
    await mount(mod("a", [], { slides }));
    confirm.mockResolvedValue(false);
    await openMenuItem(/Use a Drive deck instead/);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ description: "The 2 slides built here are removed from this module." }));
    expect(document.body.querySelector('[data-testid="pick"]')).toBeNull();
    expect(current.slides).toEqual(slides);
  });

  it("replaces the slides built here with the deck once confirmed", async () => {
    await mount(mod("a", [], { slides: [createSlide("title", "Hi")] }));
    await openMenuItem(/Use a Drive deck instead/);
    await pick();
    expect(current.slides).toBeUndefined();
    expect(current.deck?.pageId).toBe("deck-9");
  });

  it("changes the linked deck", async () => {
    await mount(mod("a", [], { slides: undefined, deck: { pageId: "deck-1", title: "First" } }));
    await click(byText(/Change deck/));
    await pick();
    expect(current.deck).toEqual({ pageId: "deck-9", title: "Picked deck" });
  });

  it("unlinks the deck after confirming, and keeps it if you cancel", async () => {
    await mount(mod("a", [], { slides: undefined, deck: { pageId: "deck-1", title: "First" } }));
    confirm.mockResolvedValue(false);
    await click(byText(/Unlink deck/));
    expect(current.deck).toBeDefined();
    confirm.mockResolvedValue(true);
    await click(byText(/Unlink deck/));
    expect(current.deck).toBeUndefined();
  });

  it("creates a new deck in your Drive, links it and opens it", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("open", vi.fn(() => tab));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, id: "new-deck" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(empty());
    await openMenuItem(/New deck in Drive/);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(NEW_DECK_URL);
    const body = init.body as FormData;
    expect(Object.fromEntries(body.entries())).toEqual({ intent: "create", kind: "Slides", isFolder: "false", title: "Git basics slides" });
    expect(current.deck).toEqual({ pageId: "new-deck", title: "Git basics slides" });
    expect(tab.location.href).toBe("/slides/new-deck");
    expect(toast.success).toHaveBeenCalled();
  });

  it("closes the new tab and links nothing when the deck can't be created", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("open", vi.fn(() => tab));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 403 })));
    await mount(empty());
    await openMenuItem(/New deck in Drive/);
    expect(current.deck).toBeUndefined();
    expect(tab.close).toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't create the deck. Try again.");
  });
});
