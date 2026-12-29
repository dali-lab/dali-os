// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

const { VersionHistoryPanel } = await import("~/components/collab/VersionHistoryPanel");
const { ToastProvider } = await import("~/components/ui/toast");
const { DialogProvider } = await import("~/components/ui/dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = { id: "v1", createdAt: new Date().toISOString(), label: null, plainTextPreview: "hi", authors: [{ id: "u1", name: "Ada Park" }], sources: ["ask-ai"] };
const detail = { ...item, plainText: "hi", html: "<p>hi</p>" };

const change = (kind: string, text: string, over = {}) => ({ kind, depth: 0, formatting: false, html: `<p>${text}</p>`, ...over });
let changes: ReturnType<typeof change>[] | null;
let list: (typeof item | Record<string, unknown>)[];
beforeEach(() => {
  changes = [change("same", "hi")];
  list = [item];
});

let root: Root;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function render(canEdit: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(String(url).includes("/changes") ? { rows: changes } : String(url).includes("/versions/v") ? detail : list),
    ),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        ToastProvider,
        null,
        createElement(
          DialogProvider,
          null,
          createElement(VersionHistoryPanel, { documentName: "doc:p1:body", canEdit, onClose: () => {} }),
        ),
      ),
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
  const row = document.body.querySelector<HTMLElement>(".cursor-pointer");
  expect(row).not.toBeNull();
  await act(async () => {
    row?.click();
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe("VersionHistoryPanel edit controls", () => {
  it("hides naming and restore for read-only viewers", async () => {
    await render(false);
    expect(document.body.textContent).not.toContain("Restore this version");
    expect(document.body.querySelector('[aria-label="Name this version"]')).toBeNull();
  });

  it("says which AI the author used", async () => {
    await render(false);
    expect(document.body.textContent!.match(/Ada Park with Ask AI/g)).toHaveLength(1);
    expect(document.querySelector('[data-testid="version-list"]')!.textContent).toContain("Ada ParkAsk AI");
  });

  it("shows naming and restore to editors", async () => {
    await render(true);
    expect(document.body.textContent).toContain("Restore this version");
    expect(document.body.querySelector('[aria-label="Name this version"]')).not.toBeNull();
  });
});

it("waits for a composed word before Enter saves a version's name", async () => {
  await render(true);
  await act(async () => document.body.querySelector<HTMLElement>('[aria-label="Name this version"]')!.click());
  const input = () => document.body.querySelector<HTMLInputElement>('input[placeholder="Name this version…"]');
  const enter = (init: KeyboardEventInit = {}) =>
    act(async () => void input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
  await enter({ isComposing: true });
  expect(input()).not.toBeNull();
  await enter();
  expect(input()).toBeNull();
});

describe("changes in a version", () => {
  const button = (name: string | RegExp) =>
    [...document.body.querySelectorAll<HTMLElement>("button")].find((b) => (typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? "")));
  const press = (name: string | RegExp) => act(async () => button(name)!.click());
  const shown = () => [...document.body.querySelectorAll("[data-change]")].map((r) => r.textContent);

  it("opens on the changes, counts them, and folds what stayed the same", async () => {
    changes = [
      change("changed", "due <del>Friday</del><ins>Monday</ins>"),
      change("added", "new"),
      change("moved", "moved up"),
      ...Array.from({ length: 6 }, (_, i) => change("same", `old ${i}`)),
    ];
    await render(true);
    expect(document.body.textContent).toContain("1 changed, 1 added, 1 moved");
    expect(document.body.querySelector("ins")!.textContent).toBe("Monday");
    expect(shown()).toEqual(["Changeddue FridayMonday", "Addednew", "Movedmoved up", "old 0", "old 1"]);
    await press("Show 4 unchanged blocks");
    expect(shown()).toHaveLength(9);
  });

  it("says when only the formatting changed", async () => {
    changes = [change("changed", "Plan", { formatting: true })];
    await render(true);
    expect(shown()).toEqual(["Formatting changedPlan"]);
  });

  it("explains an oldest version and one with no changes", async () => {
    changes = null;
    await render(true);
    expect(document.body.textContent).toContain("This is the oldest saved version");
  });

  it("says when nothing changed", async () => {
    await render(true);
    expect(document.body.textContent).toContain("Nothing changed since the previous version.");
  });

  it("switches to the whole document", async () => {
    await render(true);
    const option = [...document.body.querySelectorAll<HTMLElement>('[role="radio"]')].find((r) => r.textContent === "Document")!;
    await act(async () => option.click());
    expect(shown()).toEqual([]);
    expect(document.body.querySelector(".prose")!.innerHTML).toBe("<p>hi</p>");
    expect(document.body.textContent).not.toContain("Compared with");
  });

  it("pins only versions a person named", async () => {
    list = [item, { ...item, id: "v2", label: "Before enhance" }, { ...item, id: "v3", label: "Final draft" }];
    await render(true);
    const names = document.querySelector('[data-testid="version-list"]')!.textContent!;
    expect(names.indexOf("Final draft")).toBeLessThan(names.indexOf("Auto-saved"));
    expect(names.indexOf("Before enhance")).toBeGreaterThan(names.indexOf("Auto-saved"));
  });
});
