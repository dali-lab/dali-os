// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Checkbox } from "~/components/ui/Checkbox";
import { selectRange, useRowSelection } from "../useRowSelection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({ ids, enabled = true }: { ids: string[]; enabled?: boolean }) {
  const s = useRowSelection(ids, { enabled });
  return (
    <div>
      <output data-testid="picked">{s.selectedIds.join(",")}</output>
      <output data-testid="all">{String(s.allSelected)}</output>
      <Checkbox aria-label="all" checked={s.allSelected} onChange={s.toggleAll} />
      {ids.map((id) => (
        <Checkbox key={id} aria-label={id} checked={s.selected.has(id)} onChange={s.onRowChange(id)} />
      ))}
      <input aria-label="search" />
      <div role="dialog">
        <button type="button">inside</button>
      </div>
    </div>
  );
}

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount(ids: string[], enabled = true) {
  container = document.createElement("div");
  document.body.appendChild(container);
  const r = createRoot(container);
  root = r;
  act(() => r.render(<Harness ids={ids} enabled={enabled} />));
}
const rerender = (ids: string[]) => act(() => root!.render(<Harness ids={ids} />));

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

const picked = () => container!.querySelector("[data-testid=picked]")!.textContent;
const box = (label: string) => container!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const click = (label: string, shiftKey = false) =>
  act(() => {
    box(label).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey }));
  });
const key = (init: KeyboardEventInit, target: EventTarget = window) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });

const IDS = ["a", "b", "c", "d", "e"];

describe("selectRange", () => {
  it("adds every row between the anchor and the clicked row, in either direction", () => {
    expect([...selectRange(new Set(), IDS, "b", "d", true)].sort()).toEqual(["b", "c", "d"]);
    expect([...selectRange(new Set(), IDS, "d", "b", true)].sort()).toEqual(["b", "c", "d"]);
  });

  it("clears the range when the clicked row was already selected", () => {
    expect([...selectRange(new Set(["a", "b", "c", "d"]), IDS, "a", "c", true)]).toEqual(["d"]);
  });

  it("toggles one row when there is no anchor, the anchor is gone, or Shift is up", () => {
    expect([...selectRange(new Set(), IDS, null, "c", true)]).toEqual(["c"]);
    expect([...selectRange(new Set(), IDS, "z", "c", true)]).toEqual(["c"]);
    expect([...selectRange(new Set(), IDS, "a", "c", false)]).toEqual(["c"]);
  });
});

describe("useRowSelection", () => {
  it("toggles a row on a plain click", async () => {
    mount(IDS);
    await click("b");
    expect(picked()).toBe("b");
    await click("b");
    expect(picked()).toBe("");
  });

  it("selects a range on shift-click, in shown order", async () => {
    mount(IDS);
    await click("d");
    await click("b", true);
    expect(picked()).toBe("b,c,d");
  });

  it("extends from the last clicked row", async () => {
    mount(IDS);
    await click("a");
    await click("b", true);
    await click("e");
    await click("c", true);
    expect(picked()).toBe("a,b,c,d,e");
  });

  it("selects a single row on shift-click with no earlier click", async () => {
    mount(IDS);
    await click("c", true);
    expect(picked()).toBe("c");
  });

  it("selects and clears all from the header checkbox", async () => {
    mount(IDS);
    await click("all");
    expect(picked()).toBe("a,b,c,d,e");
    await click("all");
    expect(picked()).toBe("");
  });

  it("selects all shown rows with Cmd+A or Ctrl+A", async () => {
    mount(IDS);
    await key({ key: "a", metaKey: true });
    expect(picked()).toBe("a,b,c,d,e");
    await key({ key: "Escape" });
    await key({ key: "A", ctrlKey: true });
    expect(picked()).toBe("a,b,c,d,e");
  });

  it("leaves Cmd+A alone in a text field or a dialog", async () => {
    mount(IDS);
    await key({ key: "a", metaKey: true }, container!.querySelector("input[aria-label=search]")!);
    await key({ key: "a", metaKey: true }, container!.querySelector("[role=dialog] button")!);
    expect(picked()).toBe("");
  });

  it("clears on Escape", async () => {
    mount(IDS);
    await click("a");
    await key({ key: "Escape" });
    expect(picked()).toBe("");
  });

  it("ignores the keyboard when disabled", async () => {
    mount(IDS, false);
    await key({ key: "a", metaKey: true });
    expect(picked()).toBe("");
  });

  it("drops rows a filter hides, and a hidden anchor no longer starts a range", async () => {
    mount(IDS);
    await click("b");
    await click("d", true);
    rerender(["a", "c", "e"]);
    expect(picked()).toBe("c");
    rerender(IDS);
    await click("e", true);
    expect(picked()).toBe("c,e");
  });
});
