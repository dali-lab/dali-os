// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MentionTextInput } from "../MentionTextInput";
import { Modal } from "../Modal";
import { DialogProvider } from "../ui/dialog";
import { mentionUserCache } from "~/lib/mention-search";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mentionUserCache.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ members: [{ id: "u1", name: "Leo Brennan", handle: "leo_b" }] }),
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Harness({ dropUp }: { dropUp?: boolean }) {
  const [value, setValue] = useState("");
  return <MentionTextInput value={value} onChange={setValue} ariaLabel="Add a comment" dropUp={dropUp} />;
}

function typeInto(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function typeAt(dropUp?: boolean) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Harness dropUp={dropUp} />));
  const input = container.querySelector("input")!;
  await act(async () => {
    typeInto(input, "hi @le");
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  return input;
}

const dropdown = () =>
  [...document.querySelectorAll<HTMLElement>("[data-floating-ui-portal] div")].find((d) => d.textContent?.includes("@leo_b"));

describe("MentionTextInput", () => {
  it("names the field for assistive tech", async () => {
    const input = await typeAt();
    expect(input.getAttribute("aria-label")).toBe("Add a comment");
  });

  // .os-form dresses input[type="text"] only; an untyped input renders bare.
  it("is a typed text input so form styles reach it", async () => {
    const input = await typeAt();
    expect(input.getAttribute("type")).toBe("text");
  });

  it("opens suggestions below the field by default", async () => {
    await typeAt();
    expect(dropdown()?.dataset.side).toBe("bottom");
  });

  it("opens them above the field with dropUp", async () => {
    await typeAt(true);
    expect(dropdown()?.dataset.side).toBe("top");
  });

  it("shows suggestions for a query it has already searched before the network answers", async () => {
    const input = await typeAt();
    await act(async () => typeInto(input, "hi"));
    expect(dropdown()).toBeUndefined();

    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    await act(async () => typeInto(input, "hi @le"));
    expect(dropdown()?.textContent).toContain("@leo_b");
  });
});

describe("in a dialog", () => {
  it("lists people outside the card, and Escape closes only the list", async () => {
    const onClose = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<DialogProvider><Modal open onClose={onClose} labelledBy="t"><h2 id="t">New story</h2><Harness /></Modal></DialogProvider>));
    const card = document.querySelector("[role=dialog]")!;
    const input = card.querySelector("input")!;
    const escape = () =>
      act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    act(() => input.focus());
    await act(async () => {
      typeInto(input, "hi @le");
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(dropdown()).toBeDefined();
    expect(card.contains(dropdown()!)).toBe(false);
    await escape();
    expect(dropdown()).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Discard changes?");
    await escape();
    expect(document.body.textContent).toContain("Discard changes?");
  });

  it("Enter that accepts a word from an input method picks nobody", async () => {
    const input = await typeAt();
    act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
    expect(input.value).toBe("hi @le");
    act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(input.value).toBe("hi @leo_b ");
  });
});
