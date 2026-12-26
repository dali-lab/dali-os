// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as Y from "yjs";
import { addSlide } from "~/components/slides/deck/deck-ops";
import { createDeckUndo } from "~/components/slides/deck/deck-undo";
import { addTextBox } from "~/components/slides/deck/freeform-ops";
import { deckMap, initDeck, slidesMap } from "~/components/slides/deck/model";
import { snapshotDeck } from "~/components/slides/deck/snapshot";

const h = vi.hoisted(() => ({ doc: null as any, undo: null as any, film: null as any, stage: null as any }));

vi.mock("~/components/drive/ItemMenu", () => ({ ItemMenu: () => null }));
vi.mock("@blocknote/shadcn/style.css", () => ({}));
vi.mock("~/components/doc/theme.css", () => ({}));
vi.mock("~/components/slides/collab/slide-editor.css", () => ({}));
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ info: vi.fn(), error: vi.fn() }) }));
vi.mock("~/components/shell/page-bar-slot", () => ({ pageBarTextButton: () => "", PageBarTitle: () => null, PageBarMenuItems: () => null, PageBarPortal: () => null }));
vi.mock("~/components/shell/EditorBar", () => ({ EditorBar: () => null }));
vi.mock("~/components/doc-chrome/PageTitleHeader", () => ({ PageTitleHeader: () => null }));
vi.mock("~/components/shell/PageBarShareButton", () => ({ PageBarShareButton: () => null }));
vi.mock("~/components/sharing/ShareDialog", () => ({ ShareDialog: () => null }));
vi.mock("~/components/collab/PresenceProvider", async () => { const { createElement } = await import("react"); return { PresenceProvider: (p: any) => createElement("div", null, p.children) }; });
vi.mock("~/components/collab/PresenceBar", () => ({ PresenceBar: () => null }));
vi.mock("~/components/doc/upload", () => ({ uploadEditorImage: vi.fn(), uploadErrorMessage: () => "x", withUploadErrorToast: (f: unknown) => f, IMAGE_UPLOAD_ACCEPT: "image/*" }));
vi.mock("~/components/slides/collab/Filmstrip", () => ({ Filmstrip: (p: any) => { h.film = p; return null; } }));
vi.mock("~/components/slides/collab/SlideStage", () => ({ SlideStage: (p: any) => { h.stage = p; return null; }, DeletedSlideNotice: () => null, stageKey: (e: number, s: string) => `${e}:${s}` }));
vi.mock("~/components/slides/collab/NotesPane", () => ({ NotesPane: () => null }));
vi.mock("~/components/slides/collab/Inspector", async () => {
  const { createElement } = await import("react");
  const { Menu } = await import("~/components/ui/floating");
  return {
    Inspector: () =>
      createElement("div", null,
        createElement("button", { id: "inspector-button" }, "Download PDF"),
        createElement(Menu as any, { ariaLabel: "More", trigger: createElement("button", { type: "button", id: "more" }, "More") }, createElement((Menu as any).Item, { onSelect: () => {} }, "Rename"))),
  };
});
vi.mock("~/components/slides/collab/EditorToolbar", () => ({ EditorToolbar: () => null }));
vi.mock("~/components/slides/collab/ReadOnlyDeck", () => ({ ReadOnlyDeck: () => null }));
vi.mock("~/components/slides/collab/useSlideComments", () => ({ useSlideComments: () => ({ comments: [], error: null, post: vi.fn(), remove: vi.fn() }) }));
vi.mock("~/components/slides/collab/SlideCommentsPanel", () => ({ SlideCommentsPanel: () => null }));
vi.mock("~/components/slides/collab/useDeckDoc", () => ({
  useDeckDoc: () => ({ doc: h.doc, entry: { provider: { awareness: null } }, store: {}, undo: h.undo }),
  useDeckSnapshot: () => snapshotDeck(h.doc),
  useDeckSync: () => ({ state: "saved", synced: true }),
  useUndoState: () => ({ canUndo: false, canRedo: false }),
  useSlidePresence: () => new Map(),
  useSlideDrags: () => ({ peers: new Map(), publish: vi.fn() }),
}));
vi.mock("~/components/slides/deck/deck-undo", async (orig) => ({ ...(await orig<object>()), deckUndoExtension: () => ({}) }));
vi.mock("~/components/slides/deck/deck-ops", async (orig) => ({ ...(await orig<object>()), notesFragment: () => null }));

import SlidesEditorImpl from "../SlidesEditorImpl";
import { DialogProvider } from "~/components/ui/dialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
const props = { pageId: "p1", title: "Deck", iconEmoji: null, canEdit: true, canComment: true, canModerateComments: false, canManageAccess: false, workspaceType: "Lab", collab: { token: "t", userId: "u1", userName: "Ada", photoUrl: null } };
const rerender = () => act(() => root.render(createElement(DialogProvider, null, createElement(SlidesEditorImpl, { ...props } as never))));
const el = (id: string) => snapshotDeck(h.doc).slides[0].elements.find((e: any) => e.id === id) as any;
const press = (target: Element, key: string) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => void target.dispatchEvent(e));
  rerender();
  return e;
};

let slide = "";
let box = "";
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  h.doc = new Y.Doc();
  initDeck(h.doc);
  const undo = createDeckUndo([slidesMap(h.doc), deckMap(h.doc)]);
  h.undo = { ...undo, setCurrentSlide: vi.fn(), setNavigator: vi.fn(), manager: undo.manager, step: undo.step };
  slide = addSlide(h.doc, "blank", null);
  addSlide(h.doc, "blank", slide);
  box = addTextBox(h.doc, slide, { x: 100, y: 100 } as never) as string;
  rerender();
  act(() => h.film.onSelect(slide, { shift: false, meta: false }));
  rerender();
  act(() => h.stage.freeform.onSelect([box]));
  rerender();
  expect(h.stage.freeform.selection).toEqual([box]);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const openDelete = async () => {
  await act(async () => void h.film.onDelete(slide));
  rerender();
  const dialog = document.querySelector("[role=dialog]")!;
  expect(dialog.textContent).toContain("Delete this slide?");
  const button = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Delete")!;
  button.focus();
  return { dialog, button };
};

it("Enter on Delete in the confirm dialog is left to the button", async () => {
  const { button } = await openDelete();
  const e = press(button, "Enter");
  expect({ blocked: e.defaultPrevented, editing: h.stage.freeform.editingId }).toEqual({ blocked: false, editing: null });
});

it("Backspace in the confirm dialog leaves the item behind it alone", async () => {
  const { button } = await openDelete();
  press(button, "Backspace");
  expect(el(box)).toBeTruthy();
});

it("an arrow key in the confirm dialog doesn't move the item behind it", async () => {
  const { button } = await openDelete();
  const before = { x: el(box).x, y: el(box).y };
  press(button, "ArrowRight");
  expect({ x: el(box).x, y: el(box).y }).toEqual(before);
});

it("cutting text in the confirm dialog leaves the item behind it alone", async () => {
  const { button } = await openDelete();
  act(() => void button.dispatchEvent(new Event("cut", { bubbles: true, cancelable: true })));
  rerender();
  expect(el(box)).toBeTruthy();
});

it("undo in the confirm dialog doesn't change the deck behind it", async () => {
  const { button } = await openDelete();
  const undo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
  act(() => void button.dispatchEvent(undo));
  expect(undo.defaultPrevented).toBe(false);
});

it("Delete after clicking a panel button still removes the selected item", () => {
  press(container.querySelector("#inspector-button")!, "Delete");
  expect(el(box)).toBeFalsy();
});

it("Enter on the page edits the selected item", () => {
  press(document.body, "Enter");
  expect(h.stage.freeform.editingId).toBe(box);
});

it("Enter on a panel button is left to the button", () => {
  const e = press(container.querySelector("#inspector-button")!, "Enter");
  expect(e.defaultPrevented).toBe(false);
});

it("Enter on a menu row is left to the row", async () => {
  await act(async () => container.querySelector<HTMLButtonElement>("#more")!.click());
  const row = document.querySelector<HTMLElement>("[role=menuitem]")!;
  expect(row.textContent).toContain("Rename");
  row.focus();
  const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  act(() => void row.dispatchEvent(e));
  expect(e.defaultPrevented).toBe(false);
});

it("Enter on a menu row is left alone when nothing is selected", async () => {
  act(() => h.stage.freeform.onSelect([]));
  rerender();
  await act(async () => container.querySelector<HTMLButtonElement>("#more")!.click());
  const row = document.querySelector<HTMLElement>("[role=menuitem]")!;
  row.focus();
  const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  act(() => void row.dispatchEvent(e));
  expect(e.defaultPrevented).toBe(false);
});
