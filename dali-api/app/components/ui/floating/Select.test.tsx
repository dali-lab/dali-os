// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Select, type SelectOption } from "./Select";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
function mount(ui: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(ui));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const opts: SelectOption<string>[] = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Banana" },
];

describe("Select", () => {
  // ProseMirror treats an attribute change on a block as a document change and
  // rebuilds the block, unmounting any Select that lives in it.
  it("touches nothing outside the panel when insideEditor is set", async () => {
    const sibling = document.createElement("div");
    document.body.appendChild(sibling);
    mount(createElement(Select, { value: "a", options: opts, onChange: () => {}, ariaLabel: "Fruit", insideEditor: true }));
    await act(async () => {
      (container.querySelector("button") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.body.querySelector("[role='listbox']")).toBeTruthy();
    expect(sibling.hasAttribute("data-floating-ui-inert")).toBe(false);
    sibling.remove();
  });

  it("renders a hidden native <select name> carrying the value for <Form> submission", () => {
    mount(createElement(Select, { name: "fruit", defaultValue: "b", options: opts, ariaLabel: "Fruit" }));
    const hidden = container.querySelector("select[name='fruit']") as HTMLSelectElement | null;
    expect(hidden).toBeTruthy();
    expect(hidden!.value).toBe("b");
  });

  it("omits the hidden native select when no name is given (pure controlled)", () => {
    mount(createElement(Select, { value: "a", options: opts, onChange: () => {}, ariaLabel: "Fruit" }));
    expect(container.querySelector("select")).toBeNull();
  });

  it("shows the selected option's label on the trigger", () => {
    mount(createElement(Select, { value: "a", options: opts, onChange: () => {}, ariaLabel: "Fruit" }));
    const trigger = container.querySelector("button[aria-haspopup='listbox']");
    expect(trigger?.textContent).toContain("Apple");
  });

  it("shows the placeholder when nothing is selected", () => {
    mount(createElement(Select, { name: "fruit", options: opts, placeholder: "Pick one", ariaLabel: "Fruit" }));
    const trigger = container.querySelector("button[aria-haspopup='listbox']");
    expect(trigger?.textContent).toContain("Pick one");
  });

  it.each([
    [undefined, "Nothing to choose from"],
    ["No meetings yet", "No meetings yet"],
  ])("opens on a line of words when there are no options", async (emptyLabel, said) => {
    mount(createElement(Select, { options: [], ariaLabel: "Meeting", emptyLabel }));
    await act(async () => {
      (container.querySelector("button") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.body.textContent).toContain(said);
    expect(document.body.querySelector("[role='option']")).toBeNull();
  });

  describe("searchable", () => {
    const grouped: SelectOption<string>[] = [
      { value: "none", label: "None" },
      { value: "e1", label: "Billing", edge: "epic", hint: "Epic", context: { text: "Epic" } },
      { value: "s1", label: "Invoices", indent: 1, edge: "story", context: { text: "Story in ", accent: "Billing" } },
      { value: "e2", label: "Search", edge: "epic", hint: "Epic", context: { text: "Epic" } },
    ];

    async function open(onChange: (v: string) => void = () => {}, extra: Record<string, unknown> = {}) {
      mount(createElement(Select, { value: "none", options: grouped, onChange, ariaLabel: "Part of", searchable: true, searchPlaceholder: "Search epics", ...extra }));
      await act(async () => {
        (container.querySelector("button[aria-haspopup='listbox']") as HTMLButtonElement).click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    const rows = () => [...document.body.querySelectorAll("[role='option']")].map((r) => r.textContent);
    const box = () => document.body.querySelector("input[role='combobox']") as HTMLInputElement;
    function type(text: string) {
      act(() => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        set.call(box(), text);
        box().dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    function key(k: string) {
      act(() => {
        box().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
      });
    }

    it("shows a search box with the given placeholder and every row", async () => {
      await open();
      expect(box().placeholder).toBe("Search epics");
      expect(rows()).toEqual(["None", "BillingEpic", "Invoices", "SearchEpic"]);
    });

    it("steps indented rows in and draws their edges", async () => {
      await open();
      const options = [...document.body.querySelectorAll("[role='option']")];
      expect(options[2]!.getAttribute("data-indent")).toBe("1");
      expect(options[0]!.getAttribute("data-indent")).toBeNull();
      expect(options[1]!.innerHTML).toContain("--os-epic-edge");
      expect(options[2]!.innerHTML).toContain("--os-story-edge");
    });

    it("flattens the list while searching and describes each match", async () => {
      await open();
      type("bill");
      expect(rows()).toEqual(["BillingEpic", "InvoicesStory in Billing"]);
      const flat = document.body.querySelectorAll("[role='option']")[1]!;
      expect(flat.getAttribute("data-indent")).toBeNull();
    });

    it("says so when there is nothing to search", async () => {
      await open(undefined, { options: [], emptyLabel: "No epics yet" });
      expect(document.body.textContent).toContain("No epics yet");
      expect(document.body.textContent).not.toContain("No matches");
    });

    it("shows a no matches line when nothing matches", async () => {
      await open();
      type("zzz");
      expect(rows()).toEqual([]);
      expect(document.body.textContent).toContain("No matches");
    });

    it("picks the first match on Enter", async () => {
      const picks: string[] = [];
      await open((v: string) => picks.push(v));
      type("sea");
      key("Enter");
      expect(picks).toEqual(["e2"]);
    });

    it("moves over the filtered rows with the arrow keys", async () => {
      const picks: string[] = [];
      await open((v: string) => picks.push(v));
      type("bill");
      key("ArrowDown");
      key("ArrowDown");
      key("Enter");
      expect(picks).toEqual(["s1"]);
    });

    it("picks the clicked row", async () => {
      const picks: string[] = [];
      await open((v: string) => picks.push(v));
      act(() => (document.body.querySelectorAll("[role='option']")[3] as HTMLButtonElement).click());
      expect(picks).toEqual(["e2"]);
    });

    it("leaves a non-searchable list without a search box", async () => {
      mount(createElement(Select, { value: "a", options: opts, onChange: () => {}, ariaLabel: "Fruit" }));
      await act(async () => {
        (container.querySelector("button") as HTMLButtonElement).click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.body.querySelector("input[role='combobox']")).toBeNull();
      expect(document.body.querySelectorAll("[role='option']").length).toBe(2);
    });
  });
});
