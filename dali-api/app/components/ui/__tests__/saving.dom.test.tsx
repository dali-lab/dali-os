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
    await render(<SaveBar error={null} dirty={false} onDiscard={() => {}} />);
    expect(host.querySelector("[data-save-bar]")).toBeNull();
  });

  it("discards, saves, and says why it can't", async () => {
    const onDiscard = vi.fn();
    const onSave = vi.fn();
    await render(<SaveBar error={null} dirty onDiscard={onDiscard} onSave={onSave} />);
    expect(host.textContent).toContain("Unsaved changes");
    act(() => button("Discard")!.click());
    act(() => button("Save changes")!.click());
    expect(onDiscard).toHaveBeenCalledOnce();
    expect(onSave).toHaveBeenCalledOnce();
    await render(<SaveBar dirty disabled error="Pick a day." onDiscard={onDiscard} onSave={onSave} />);
    expect(host.textContent).toContain("Pick a day.");
    expect(button("Save changes")!.disabled).toBe(true);
  });

  it("can ask for a save when nothing was edited, with nothing to discard", async () => {
    await render(<SaveBar error={null} dirty note="Copied from the last round." onSave={() => {}} />);
    expect(host.textContent).toContain("Copied from the last round.");
    expect(button("Discard")).toBeUndefined();
    expect(button("Save changes")).toBeTruthy();
  });

  it("submits the form it sits in", async () => {
    await render(<SaveBar error={null} dirty onDiscard={() => {}} />);
    expect(button("Save changes")!.type).toBe("submit");
    expect(button("Discard")!.type).toBe("button");
  });
});

describe("useFormDirty", () => {
  function Zone() {
    const [zone, setZone] = useState("east");
    const [tags, setTags] = useState(["React"]);
    return (
      <>
        <input type="hidden" name="zone" value={zone} />
        <button type="button" onClick={() => setZone("west")}>West</button>
        {tags.map((t) => <input key={t} type="text" name="tag" defaultValue={t} />)}
        <button type="button" onClick={() => setTags([])}>Remove React</button>
      </>
    );
  }
  function Form({ name = "Ada", saving = false, error = null }: { name?: string; saving?: boolean; error?: string | null }) {
    const { dirty, discard, error: shown, formRef, formKey } = useFormDirty({ saving, error });
    return (
      <form key={formKey} ref={formRef} onSubmit={(e) => e.preventDefault()}>
        <input name="name" defaultValue={name} />
        <Zone />
        <SaveBar dirty={dirty} saving={saving} error={shown} onDiscard={discard} />
      </form>
    );
  }
  const input = () => host.querySelector<HTMLInputElement>("input[name=name]")!;
  const type = (value: string) =>
    act(async () => {
      input().value = value;
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
  const press = (text: string) =>
    act(async () => {
      button(text)!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  const bar = () => host.querySelector("[data-save-bar]");

  it("follows typing, and typing it back", async () => {
    await render(<Form />);
    expect(bar()).toBeNull();
    await type("Ada P");
    expect(bar()).not.toBeNull();
    await type("Ada");
    expect(bar()).toBeNull();
  });

  it("notices a picker that writes a hidden input", async () => {
    await render(<Form />);
    await press("West");
    expect(bar()).not.toBeNull();
  });

  it("notices a field that was removed", async () => {
    await render(<Form />);
    await press("Remove React");
    expect(bar()).not.toBeNull();
  });

  it("puts the saved values back on discard", async () => {
    await render(<Form />);
    await type("Grace");
    await press("Discard");
    expect(input().value).toBe("Ada");
    expect(bar()).toBeNull();
  });

  it("keeps unsaved edits when the page's data refreshes or something else saves", async () => {
    await render(<Form />);
    await type("Grace");
    await render(<Form name="Ada L" saving />);
    await render(<Form name="Ada L" />);
    expect(input().value).toBe("Grace");
    expect(bar()).not.toBeNull();
  });

  it("settles after a save, even when the server keeps the old value", async () => {
    await render(<Form />);
    await type("Ada ");
    await press("Save changes");
    await render(<Form saving />);
    await render(<Form />);
    expect(bar()).toBeNull();
  });

  it("stays after a save that was refused", async () => {
    await render(<Form />);
    await type("");
    await press("Save changes");
    await render(<Form saving />);
    await render(<Form error="No." />);
    expect(bar()).not.toBeNull();
  });

  it("stays for an edit made while saving", async () => {
    await render(<Form />);
    await type("Grace");
    await press("Save changes");
    await render(<Form saving />);
    await type("Grace H");
    await render(<Form />);
    expect(bar()).not.toBeNull();
  });
});
