// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Button } from "~/components/ui/Button";
import { SaveBar } from "~/components/ui/SaveBar";
import { SaveStatus } from "~/components/ui/SaveStatus";
import { SkeletonRows, SkeletonText } from "~/components/ui/Skeleton";
import { useFormDirty } from "~/hooks/useFormDirty";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const render = async (node: ReactNode) => {
  if (!host?.isConnected) {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  }
  await act(async () => root.render(node));
};
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text);

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("Button pending", () => {
  it("keeps its words, shows a spinner and can't be pressed again", async () => {
    const onClick = vi.fn();
    await render(<Button pending onClick={onClick}>Export</Button>);
    const b = button("Export")!;
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(b.querySelector(".dali-btn-spinner")).not.toBeNull();
    act(() => b.click());
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is an ordinary button at rest, and stays disabled when only disabled", async () => {
    await render(<Button disabled>Export</Button>);
    expect(button("Export")!.hasAttribute("aria-busy")).toBe(false);
    expect(button("Export")!.disabled).toBe(true);
    expect(host.querySelector(".dali-btn-spinner")).toBeNull();
  });
});

describe("SaveStatus", () => {
  it.each([
    ["saving", "Saving"],
    ["saved", "Saved"],
    ["offline", "Offline"],
    ["idle", ""],
    ["error", "Not saved. Try again"],
  ] as const)("says %s as %s", async (state, text) => {
    await render(<SaveStatus state={state} />);
    expect(host.querySelector("[role=status]")!.textContent).toBe(text);
  });

  it("retries from the words when it can", async () => {
    const onRetry = vi.fn();
    await render(<SaveStatus state="error" onRetry={onRetry} />);
    act(() => button("Try again")!.click());
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("SaveBar", () => {
  it("shows only when something changed", async () => {
    await render(<SaveBar dirty={false} onDiscard={() => {}} />);
    expect(host.querySelector("[data-save-bar]")).toBeNull();
  });

  it("discards, saves, and says why it can't", async () => {
    const onDiscard = vi.fn();
    const onSave = vi.fn();
    await render(<SaveBar dirty onDiscard={onDiscard} onSave={onSave} />);
    expect(host.textContent).toContain("Unsaved changes");
    act(() => button("Discard")!.click());
    act(() => button("Save changes")!.click());
    expect(onDiscard).toHaveBeenCalledOnce();
    expect(onSave).toHaveBeenCalledOnce();
    await render(<SaveBar dirty disabled error="Pick a day." onDiscard={onDiscard} onSave={onSave} />);
    expect(host.textContent).toContain("Pick a day.");
    expect(button("Save changes")!.disabled).toBe(true);
  });

  it("submits the form it sits in", async () => {
    await render(<SaveBar dirty onDiscard={() => {}} />);
    expect(button("Save changes")!.type).toBe("submit");
    expect(button("Discard")!.type).toBe("button");
  });
});

describe("useFormDirty", () => {
  function Zone() {
    const [zone, setZone] = useState("east");
    return (
      <>
        <input type="hidden" name="zone" value={zone} />
        <button type="button" onClick={() => setZone("west")}>West</button>
      </>
    );
  }
  function Form({ saved }: { saved: { name: string } }) {
    const { dirty, discard, formRef, formKey } = useFormDirty(saved);
    return (
      <form key={formKey} ref={formRef}>
        <input name="name" defaultValue={saved.name} />
        <Zone />
        <SaveBar dirty={dirty} onDiscard={discard} />
      </form>
    );
  }
  const input = () => host.querySelector<HTMLInputElement>("input[name=name]")!;
  const type = (value: string) =>
    act(async () => {
      input().value = value;
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
  const bar = () => host.querySelector("[data-save-bar]");

  it("follows typing, and typing it back", async () => {
    await render(<Form saved={{ name: "Ada" }} />);
    expect(bar()).toBeNull();
    await type("Ada P");
    expect(bar()).not.toBeNull();
    await type("Ada");
    expect(bar()).toBeNull();
  });

  it("notices a picker that writes a hidden input", async () => {
    await render(<Form saved={{ name: "Ada" }} />);
    await act(async () => {
      button("West")!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(bar()).not.toBeNull();
  });

  it("puts the saved values back on discard, and settles after a save", async () => {
    await render(<Form saved={{ name: "Ada" }} />);
    await type("Grace");
    await act(async () => button("Discard")!.click());
    expect(input().value).toBe("Ada");
    expect(bar()).toBeNull();
    await type("Grace");
    await render(<Form saved={{ name: "Grace" }} />);
    expect(bar()).toBeNull();
  });
});

describe("Skeleton", () => {
  it("names what is loading once and hides the shapes", async () => {
    await render(<><SkeletonRows rows={3} label="Loading decks" /><SkeletonText lines={2} label="Loading note" /></>);
    const status = [...host.querySelectorAll("[role=status]")];
    expect(status.map((s) => s.getAttribute("aria-label"))).toEqual(["Loading decks", "Loading note"]);
    expect(host.querySelectorAll(".os-skeleton:not([aria-hidden=true])")).toHaveLength(0);
  });
});
