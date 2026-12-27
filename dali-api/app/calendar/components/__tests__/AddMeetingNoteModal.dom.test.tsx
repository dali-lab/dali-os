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
const { DialogProvider } = await import("~/components/ui/dialog");
const { FeatureFlagsProvider } = await import("~/components/FeatureFlags");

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

describe("AddMeetingNoteModal with something typed", () => {
  const question = () =>
    Array.from(document.body.querySelectorAll<HTMLElement>("[role='dialog']")).find((d) => d.textContent?.includes("Discard"));
  const zOf = (el: Element) => Number(/z-\[?(\d+)/.exec(el.closest(".os-modal-overlay, [class*='z-']")!.className)?.[1]);

  beforeEach(async () => {
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(createElement(DialogProvider, null, createElement(AddMeetingNoteButton, { meetingId: "m1" }))));
    await click(button("Add meeting note"));
    await act(async () => {});
    await click(button("New notebook…"));
    const name = document.body.querySelector<HTMLInputElement>("#meeting-notebook-name")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Studio notes");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    name.focus();
  });

  it("asks above the card on Cancel, and Discard closes it", async () => {
    const card = heading("Add meeting note")!;
    await click(button("Cancel"));
    expect(question()).toBeTruthy();
    expect(zOf(question()!)).toBeGreaterThan(zOf(card));
    await click(Array.from(question()!.querySelectorAll("button")).find((b) => b.textContent === "Discard"));
    expect(heading("Add meeting note")).toBeUndefined();
  });

  it("asks before Escape drops it too", async () => {
    pressEscape();
    await act(async () => {});
    expect(question()).toBeTruthy();
    expect(heading("Add meeting note")).toBeTruthy();
  });
});

describe("AddMeetingNoteModal with simple filing on", () => {
  beforeEach(async () => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: String(url).startsWith("/api/notebooks/default"),
        json: async () => ({ kind: "new", notebook: null, newPath: "General ▸ Meetings" }),
      })),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(FeatureFlagsProvider, {
          flags: { "meeting-notes-simple-filing": true },
          children: createElement(AddMeetingNoteButton, { meetingId: "m1", meetingTitle: "Weekly sync" }),
        }),
      ),
    );
    await click(button("Add meeting note"));
    await act(async () => {});
  });

  it("opens straight on the form: no chooser first", () => {
    expect(heading("Add meeting note")).toBeTruthy();
    expect(heading("Choose a notebook")).toBeUndefined();
    expect(button("New notebook…")).toBeUndefined();
  });

  it("says who can open the notes and where they are saved, and can be added", () => {
    expect(document.body.textContent).toContain("Only the people invited can open them.");
    expect(document.body.textContent).toContain("Saved in General › Meetings.");
    expect(button("Change")).toBeTruthy();
    expect(button("Add note")!.hasAttribute("disabled")).toBe(false);
  });
});
