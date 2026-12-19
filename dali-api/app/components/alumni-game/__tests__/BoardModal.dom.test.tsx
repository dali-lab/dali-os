// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("../sound", () => ({ playSfx: vi.fn() }));

import { BoardModal, tiltFor, type BoardItem } from "../BoardModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
let posts: Record<string, unknown>[];

const note = (over: Partial<BoardItem> = {}): BoardItem => ({
  id: "i1",
  text: "miss you all",
  sticker: null,
  color: "mint",
  x: 0.25,
  y: 0.5,
  createdAt: "2026-12-19T12:00:00Z",
  author: { id: "u2", name: "Grace" },
  canRemove: false,
  ...over,
});

function serve(board: unknown, add?: (body: Record<string, unknown>) => Response) {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        posts.push(body);
        if (body.intent === "remove") return Response.json({ ok: true });
        return add ? add(body) : Response.json({ ok: true, item: note({ id: "new", text: body.text ?? null, sticker: body.sticker ?? null, canRemove: true }) });
      }
      return board instanceof Response ? board : Response.json(board);
    }),
  );
}

const board = (items: BoardItem[] = [], extra: Record<string, unknown> = {}) => ({
  owner: { id: "u2", name: "Grace", isYou: false },
  items,
  canAdd: true,
  ...extra,
});

async function render(boardKey = "u2", onBack?: () => void) {
  await act(async () => root.render(createElement(BoardModal, { boardKey, onClose, onBack })));
}

const cork = () => host.querySelector<HTMLDivElement>(".ag-board-cork")!;
const button = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label)!;
function type(value: string) {
  const area = host.querySelector<HTMLTextAreaElement>("textarea")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function clickCork(x: number, y: number) {
  vi.spyOn(cork(), "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 800, height: 400 } as DOMRect);
  await act(async () => cork().dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y })));
}

beforeEach(() => {
  onClose.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("BoardModal", () => {
  it("shows whose board it is and pins each note where it was left, signed", async () => {
    serve(board([note()]));
    await render();
    expect(host.querySelector("h2")?.textContent).toBe("Grace's board");
    const pinned = host.querySelector<HTMLElement>(".ag-board-note")!;
    expect(pinned.style.left).toBe("25%");
    expect(pinned.dataset.color).toBe("mint");
    expect(pinned.textContent).toContain("miss you all");
    expect(pinned.querySelector("figcaption")?.textContent).toBe("Grace");
    expect(pinned.querySelector(".ag-board-remove")).toBeNull();
  });

  it("has an empty state for someone else's board and for your own", async () => {
    serve(board());
    await render();
    expect(host.textContent).toContain("Nothing here yet. Leave the first note.");
    act(() => root.unmount());
    root = createRoot(host);
    serve(board([], { owner: { id: "u1", name: "Ada", isYou: true } }));
    await render("u1");
    expect(host.querySelector("h2")?.textContent).toBe("Your board");
    expect(host.textContent).toContain("Notes and stickers from other alumni show up here.");
  });

  it("pins a written note where you click, in the picked color", async () => {
    serve(board());
    await render();
    type("hello from the lab");
    act(() => button("pink").click());
    await clickCork(200, 100);
    expect(posts).toEqual([{ intent: "add", board: "u2", x: 0.25, y: 0.25, text: "hello from the lab", color: "pink" }]);
    expect(host.querySelectorAll(".ag-board-note")).toHaveLength(1);
    expect(host.querySelector("textarea")?.value).toBe("");
  });

  it("does nothing on a click until there's something to pin", async () => {
    serve(board());
    await render();
    await clickCork(100, 100);
    expect(posts).toEqual([]);
    expect(button("Pin it anywhere").disabled).toBe(true);
  });

  it("places a picked sticker, and can pin anywhere without the mouse", async () => {
    serve(board());
    await render();
    act(() => button("Sticker").click());
    act(() => button("pizza").click());
    await act(async () => button("Pin it anywhere").click());
    expect(posts[0]).toEqual(expect.objectContaining({ intent: "add", sticker: "pizza" }));
    expect(host.querySelector(".ag-board-sticker img")?.getAttribute("alt")).toBe("pizza sticker from Grace");
  });

  it("takes down what you're allowed to", async () => {
    serve(board([note({ canRemove: true })]));
    await render();
    await act(async () => button("Take it down").click());
    expect(posts).toEqual([{ intent: "remove", id: "i1" }]);
    expect(host.querySelector(".ag-board-note")).toBeNull();
  });

  it("says why a note couldn't be pinned", async () => {
    serve(board(), () => Response.json({ error: "This board is full." }, { status: 409 }));
    await render();
    type("hi");
    await clickCork(10, 10);
    expect(host.querySelector("[role=alert]")?.textContent).toBe("This board is full.");
  });

  it("hides the tools once you've filled your space", async () => {
    serve(board([], { canAdd: false }));
    await render();
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.textContent).toContain("You've filled your space on this board.");
  });

  it("says when the board can't be opened", async () => {
    serve(Response.json({ error: "That board doesn't exist." }, { status: 404 }));
    await render();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("That board doesn't exist.");
  });

  it("closes from the button or Escape", async () => {
    serve(board());
    await render();
    act(() => button("Close board").click());
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("tiltFor", () => {
  it("gives each item a small steady tilt", () => {
    expect(tiltFor("abc")).toBe(tiltFor("abc"));
    for (const id of ["a", "b", "clx123", "zzz"]) expect(Math.abs(tiltFor(id))).toBeLessThanOrEqual(3);
  });

  it("fetches the board by its key, including a lab character's", async () => {
    serve(board([], { owner: { id: "npc:tim", name: "Tim", isYou: false } }));
    await render("npc:tim");
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/alumni-game/board?board=npc%3Atim");
    expect(host.querySelector("h2")?.textContent).toBe("Tim's board");
  });

  it("offers a way back to all boards only when opened from the list", async () => {
    serve(board());
    await render();
    expect(host.querySelector(".ag-board-back")).toBeNull();
    const onBack = vi.fn();
    await render("u2", onBack);
    await act(async () => host.querySelector<HTMLButtonElement>(".ag-board-back")!.click());
    expect(onBack).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
