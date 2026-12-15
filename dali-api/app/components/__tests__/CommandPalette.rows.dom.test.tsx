// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandPalette, paletteSearchCache } from "../CommandPalette";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};

let container: HTMLDivElement;
let root: Root;

const NOW = Date.parse("2026-12-04T12:00:00Z");
const results = [
  {
    type: "document",
    id: "d1",
    title: "Week 3 notes",
    subtitle: "the query engine rollout",
    context: "General › Plans",
    changedAt: new Date(NOW - 3 * 24 * 3_600_000).toISOString(),
    snippet: "…the query engine rollout…",
    url: "/documents/d1",
  },
  { type: "person", id: "u1", title: "Ada Query", subtitle: "ada@example.edu", url: "/members/u1" },
];

async function search() {
  const input = document.body.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "query");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
}

const row = (title: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>("button[data-idx]")].find((b) => b.textContent?.includes(title))!;

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["setTimeout", "clearTimeout", "Date"] });
  paletteSearchCache.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ results }) })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(createElement(CommandPalette, { open: true, onClose: () => {}, focusMode: false, onOpen: () => {} })),
  );
  await search();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CommandPalette result rows", () => {
  it("shows the context instead of the subtitle, with the age in its own lane", () => {
    const doc = row("Week 3 notes");
    expect(doc.textContent).toContain("General › Plans");
    expect(doc.textContent).not.toContain("the query engine rollout…General");
    expect(doc.querySelector("span.w-6")?.textContent).toBe("3d");
  });

  it("bolds the query words in the title and the snippet line", () => {
    const doc = row("Week 3 notes");
    const bold = [...doc.querySelectorAll("span.font-semibold")].map((n) => n.textContent);
    expect(bold).toEqual(["query"]);
    expect(doc.querySelector("span.pl-7")?.textContent).toBe("…the query engine rollout…");
    const person = row("Ada Query");
    expect([...person.querySelectorAll("span.font-semibold")].map((n) => n.textContent)).toEqual(["Query"]);
  });

  it("keeps a person row on the email with an empty time lane and no snippet line", () => {
    const person = row("Ada Query");
    expect(person.textContent).toContain("ada@example.edu");
    expect(person.querySelector("span.w-6")?.textContent).toBe("");
    expect(person.querySelector("span.pl-7")).toBeNull();
  });
});
