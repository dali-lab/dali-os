// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BoardDirectory } from "../BoardDirectory";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onPick = vi.fn();
const onClose = vi.fn();

const BOARDS = [
  { key: "npc:tim", name: "Tim", kind: "npc", notes: 4, isYou: false },
  { key: "u1", name: "Ada Lovelace", kind: "alum", notes: 0, isYou: false },
  { key: "me", name: "Grace Hopper", kind: "alum", notes: 2, isYou: true },
];

function serve(boards: unknown[] | Response) {
  vi.stubGlobal("fetch", vi.fn(async () => (boards instanceof Response ? boards : Response.json({ boards }))));
}

async function render() {
  await act(async () => root.render(createElement(BoardDirectory, { onPick, onClose })));
  await act(async () => vi.advanceTimersByTimeAsync(200));
}

const rows = () => [...host.querySelectorAll<HTMLButtonElement>(".ag-board-row")];

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("BoardDirectory", () => {
  it("lists every board with how much is pinned, tagging characters and you", async () => {
    serve(BOARDS);
    await render();
    expect(rows().map((r) => r.textContent)).toEqual([
      "TimLab regular4 pinned",
      "Ada Lovelace0 pinned",
      "Grace Hopper (you)2 pinned",
    ]);
  });

  it("opens the board you pick", async () => {
    serve(BOARDS);
    await render();
    await act(async () => rows()[1].click());
    expect(onPick).toHaveBeenCalledWith("u1");
  });

  it("searches by name", async () => {
    serve(BOARDS);
    await render();
    const input = host.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "ada");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(vi.mocked(fetch).mock.calls.at(-1)![0]).toBe("/api/alumni-game/boards?q=ada");
  });

  it("says when there are no boards, or none match the search", async () => {
    serve([]);
    await render();
    expect(host.querySelector(".ag-board-empty")?.textContent).toBe("No boards yet.");
    const input = host.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "zed");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(host.querySelector(".ag-board-empty")?.textContent).toBe('No boards match "zed".');
  });

  it("shows an error when the list can't load", async () => {
    serve(new Response("nope", { status: 500 }));
    await render();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Couldn't load the boards.");
  });

  it("closes on Escape or the close button", async () => {
    serve(BOARDS);
    await render();
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Close boards"]')!.click());
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
