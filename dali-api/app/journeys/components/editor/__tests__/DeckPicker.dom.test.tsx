// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DeckPicker, DECK_SEARCH_URL } from "../DeckPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onPick = vi.fn();
const fetchMock = vi.fn();

const deck = (id: string, title: string) => ({ id, title, updatedAt: "2026-12-01T00:00:00.000Z" });
const reply = (decks: ReturnType<typeof deck>[]) => new Response(JSON.stringify({ decks }), { status: 200 });

async function mount(open = true) {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<DeckPicker open={open} onClose={() => {}} onPick={onPick} />));
  await act(async () => vi.runAllTimersAsync());
}
const text = () => document.body.textContent ?? "";
const search = () => document.body.querySelector<HTMLInputElement>('input[aria-label="Search decks"]')!;
async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), value);
    search().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => vi.runAllTimersAsync());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("DeckPicker", () => {
  it("lists your recent decks when opened and picks one", async () => {
    fetchMock.mockResolvedValue(reply([deck("d1", "Welcome deck"), deck("d2", "")]));
    await mount();
    expect(fetchMock.mock.calls[0][0]).toBe(`${DECK_SEARCH_URL}?q=`);
    expect(text()).toContain("Welcome deck");
    expect(text()).toContain("Untitled deck");
    const row = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Welcome deck"))!;
    await act(async () => row.click());
    expect(onPick).toHaveBeenCalledWith(deck("d1", "Welcome deck"));
  });

  it("searches by what you type", async () => {
    fetchMock.mockResolvedValueOnce(reply([deck("d1", "Welcome deck")])).mockResolvedValueOnce(reply([deck("d3", "Git deck")]));
    await mount();
    await type(" git ");
    expect(fetchMock.mock.calls[1][0]).toBe(`${DECK_SEARCH_URL}?q=git`);
    expect(text()).toContain("Git deck");
    expect(text()).not.toContain("Welcome deck");
  });

  it("says when no deck matches a search", async () => {
    fetchMock.mockResolvedValueOnce(reply([deck("d1", "Welcome deck")])).mockResolvedValueOnce(reply([]));
    await mount();
    await type("zzz");
    expect(text()).toContain("No decks match this search");
  });

  it("says what shows up there when you have no decks", async () => {
    fetchMock.mockResolvedValue(reply([]));
    await mount();
    expect(text()).toContain("No decks yet");
    expect(text()).toContain("Decks you make or can open in Drive show up here.");
  });

  it("doesn't search while closed", async () => {
    await mount(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
