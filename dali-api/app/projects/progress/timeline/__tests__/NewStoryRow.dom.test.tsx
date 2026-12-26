// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NewStoryRow } from "../NewStoryRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});

const epics = [
  { id: "e1", title: "Accounts" },
  { id: "e2", title: "Billing" },
];

function setup(onCreate: (epicId: string, title: string) => Promise<boolean> = vi.fn(async () => true)) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<NewStoryRow epics={epics} onCreate={onCreate} onClose={() => {}} />));
  return { onCreate };
}

const rows = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function openEpics() {
  await act(async () => {
    host!.querySelector<HTMLButtonElement>('[aria-label="Epic"]')!.click();
  });
  await settle();
}

describe("NewStoryRow epic picker", () => {
  it("keeps the epic picker inside its slot however long the epic's name is", () => {
    setup();
    expect(host!.querySelector('[aria-label="Epic"]')!.className).toContain("w-full");
  });

  it("searches the epics as you type and creates the story under the pick", async () => {
    const { onCreate } = setup();
    await openEpics();
    expect(rows()).toEqual(["Accounts", "Billing"]);
    type(document.querySelector<HTMLInputElement>("input[aria-label='Search epics']")!, "bil");
    expect(rows()).toEqual(["Billing"]);
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[role=option]")!.click();
    });
    await settle();
    const name = host!.querySelector<HTMLInputElement>('[aria-label="New story"]')!;
    type(name, "Invoices");
    await act(async () => {
      name.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    await settle();
    expect(onCreate).toHaveBeenCalledWith("e2", "Invoices");
  });
});
