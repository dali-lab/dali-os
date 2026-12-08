// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router", () => ({
  useFetcher: () => ({ state: "idle", data: undefined, submit: vi.fn() }),
  useNavigate: () => vi.fn(),
}));
vi.mock("~/calendar/lib/useFiledNoteToast", () => ({ useFiledNoteToast: () => vi.fn() }));
vi.mock("~/calendar/lib/useSeriesNotebook", () => ({
  useSeriesNotebook: () => ({ offerFutureFiling: vi.fn() }),
}));

const { AddMeetingNoteButton } = await import("~/calendar/components/AddMeetingNoteModal");

let container: HTMLDivElement;
let root: Root;

const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
const heading = (text: string) =>
  Array.from(document.body.querySelectorAll("h2")).find((h) => h.textContent === text);
const overlays = () => document.body.querySelectorAll(".os-modal-overlay").length;

async function click(el: HTMLElement | undefined | null) {
  await act(async () => el!.click());
}
function pressEscape() {
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
}

async function mount(fetchImpl: () => Promise<unknown> | Promise<never>) {
  vi.stubGlobal("fetch", vi.fn(fetchImpl));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(AddMeetingNoteButton, { meetingId: "m1" })));
  await click(button("Add meeting note"));
  await act(async () => {});
}

beforeEach(async () => {
  await mount(async () => ({ ok: false, json: async () => ({}) }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("AddMeetingNoteModal", () => {
  it("opens as the notebook chooser: one card, no stacked dialog", () => {
    expect(heading("Choose a notebook")).toBeTruthy();
    expect(heading("Add meeting note")).toBeUndefined();
    expect(overlays()).toBe(1);
    expect(button("New notebook…")).toBeTruthy();
  });

  it("backs out of the whole flow on Escape from the chooser", () => {
    pressEscape();
    expect(heading("Choose a notebook")).toBeUndefined();
    expect(overlays()).toBe(0);
  });

  it("turns the same card into the form when New notebook is picked", async () => {
    await click(button("New notebook…"));
    expect(heading("Add meeting note")).toBeTruthy();
    expect(heading("Choose a notebook")).toBeUndefined();
    expect(overlays()).toBe(1);
    expect(document.body.querySelector("#meeting-notebook-name")).toBeTruthy();
    expect(button("Add note")).toBeTruthy();
  });

  it("returns the card to the chooser from the back chevron", async () => {
    await click(button("New notebook…"));
    await click(document.body.querySelector<HTMLButtonElement>("[aria-label='Back to notebooks']"));
    expect(heading("Choose a notebook")).toBeTruthy();
    expect(heading("Add meeting note")).toBeUndefined();
  });

  it("shows the chooser without waiting for the meeting context", async () => {
    act(() => root.unmount());
    container.remove();
    await mount(() => new Promise<never>(() => {}));
    expect(heading("Choose a notebook")).toBeTruthy();
    expect(button("New notebook…")).toBeTruthy();
  });
});
