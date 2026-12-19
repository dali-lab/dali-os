// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Combobox } from "./Combobox";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SelectOption } from "./Select";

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
  { value: "15", label: "15 min" },
  { value: "30", label: "30 min" },
];

// Simulate real typing: React tracks the input's value, so we set it through
// the native setter before dispatching so onChange sees the new value.
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function input(): HTMLInputElement {
  return container.querySelector("input[role='combobox']") as HTMLInputElement;
}
function open() {
  act(() => input().dispatchEvent(new MouseEvent("click", { bubbles: true })));
}
function options(): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll("button[role='option']"));
}

const allowMinutes = (q: string): SelectOption | null =>
  /^\d+$/.test(q) && Number(q) >= 5 && Number(q) <= 480 ? { value: q, label: `${q} min` } : null;

describe("Combobox", () => {
  it("shows the selected option's label on the trigger", () => {
    mount(createElement(Combobox, { value: "30", options: opts, onChange: () => {}, ariaLabel: "Length" }));
    expect(input().value).toBe("30 min");
  });

  it("offers a typed custom value as a selectable row", () => {
    mount(createElement(Combobox, { value: "30", options: opts, onChange: () => {}, ariaLabel: "Length", allowCustom: allowMinutes }));
    open();
    type(input(), "45");
    expect(options().map((o) => o.textContent)).toContain("45 min");
  });

  it("commits the custom value via onChange", () => {
    let chosen = "";
    mount(
      createElement(Combobox, {
        value: "30",
        options: opts,
        onChange: (v: string) => (chosen = v),
        ariaLabel: "Length",
        allowCustom: allowMinutes,
      }),
    );
    open();
    type(input(), "45");
    const row = options().find((o) => o.textContent === "45 min")!;
    act(() => row.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(chosen).toBe("45");
  });

  it("does not offer a custom row the parser rejects", () => {
    mount(createElement(Combobox, { value: "30", options: opts, onChange: () => {}, ariaLabel: "Length", allowCustom: allowMinutes }));
    open();
    type(input(), "999"); // above the max
    expect(options().map((o) => o.textContent)).not.toContain("999 min");
  });

  it("does not duplicate a custom row that already matches an option", () => {
    mount(createElement(Combobox, { value: "30", options: opts, onChange: () => {}, ariaLabel: "Length", allowCustom: allowMinutes }));
    open();
    type(input(), "15");
    expect(options().filter((o) => o.textContent === "15 min")).toHaveLength(1);
  });

  it("calls onQueryChange with every typed value, for a caller that loads options asynchronously", () => {
    const onQueryChange = vi.fn();
    mount(createElement(Combobox, { value: "", options: [], onChange: () => {}, ariaLabel: "Member", onQueryChange }));
    open();
    type(input(), "al");
    expect(onQueryChange).toHaveBeenCalledWith("al");
    type(input(), "ale");
    expect(onQueryChange).toHaveBeenCalledWith("ale");
  });

  it("displays options added to the list after onQueryChange triggered an async search", () => {
    let currentOptions: SelectOption[] = [];
    const onQueryChange = vi.fn((q: string) => {
      currentOptions = q === "al" ? [{ value: "u1", label: "Alex Kim" }] : [];
      rerender();
    });
    function rerender() {
      act(() =>
        root.render(
          createElement(Combobox, { value: "", options: currentOptions, onChange: () => {}, ariaLabel: "Member", onQueryChange }),
        ),
      );
    }
    mount(createElement(Combobox, { value: "", options: currentOptions, onChange: () => {}, ariaLabel: "Member", onQueryChange }));
    open();
    type(input(), "al");
    expect(options().map((o) => o.textContent)).toContain("Alex Kim");
  });

  it("filters on an option's description as well as its label", () => {
    const people: SelectOption[] = [
      { value: "u1", label: "Ada Lovelace", description: "Engineering" },
      { value: "u2", label: "Grace Hopper", description: "Design" },
    ];
    mount(createElement(Combobox, { value: "", options: people, onChange: () => {}, ariaLabel: "Member" }));
    open();
    type(input(), "design");
    expect(options().map((o) => o.textContent)).toEqual(["Grace HopperDesign"]);
  });

  it("gives each instance its own list id when no ariaLabel is passed", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        createElement("div", null,
          createElement(Combobox, { value: "", options: opts, onChange: () => {} }),
          createElement(Combobox, { value: "", options: opts, onChange: () => {} }),
        ),
      ),
    );
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>("input[role='combobox']"));
    act(() => inputs[0].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const firstId = inputs[0].getAttribute("aria-controls");
    act(() => inputs[0].dispatchEvent(new FocusEvent("blur")));
    act(() => inputs[1].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const secondId = inputs[1].getAttribute("aria-controls");
    expect(firstId).toBeTruthy();
    expect(secondId).toBeTruthy();
    expect(firstId).not.toBe(secondId);
  });

  it("shows displayValue on the closed input and renders custom row labels", () => {
    mount(
      createElement(Combobox, {
        value: "30",
        options: opts,
        onChange: () => {},
        displayValue: "Half an hour",
        renderLabel: (o: SelectOption<string>, q: string) => `${o.label}|${q}`,
      }),
    );
    expect(input().value).toBe("Half an hour");
    open();
    type(input(), "3");
    expect(options()[0].textContent).toContain("30 min|3");
  });
});

describe("Combobox field box", () => {
  it("holds the input and the caret in one data-combobox wrapper", () => {
    const html = renderToStaticMarkup(
      createElement(Combobox, { value: "", onChange: () => {}, options: [], ariaLabel: "x" }),
    );
    const wrapper = html.match(/<div[^>]*data-combobox[^>]*>([\s\S]*?)<\/div>/);
    expect(wrapper).not.toBeNull();
    expect(wrapper![1]).toContain("<input");
    expect(wrapper![1]).toContain("<svg");
  });

  it("styles the wrapper, not the input, as the form field so the caret sits inside", () => {
    const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
    expect(css).toMatch(/\.os-form \[data-combobox\] \{[^}]*border: 1px solid/);
    expect(css).toMatch(/\.os-form \[data-combobox\] input\[type="text"\] \{[^}]*border: 0/);
  });
});

describe("Combobox worst-case states", () => {
  const LONG = "Accessible Design Systems for Dartmouth Student-Run Organizations, Spring Miniseries Part 3 of 5";
  const longOpts: SelectOption<string>[] = [{ value: "a", label: LONG }];

  it("keeps the full selected label reachable (title) when the input truncates it", () => {
    mount(createElement(Combobox, { value: "a", options: longOpts, onChange: () => {}, ariaLabel: "W" }));
    expect(input().title).toBe(LONG);
    expect(input().className).toContain("text-ellipsis");
  });

  it("dims the whole box when disabled, not just the input", () => {
    mount(createElement(Combobox, { value: "a", options: longOpts, onChange: () => {}, ariaLabel: "W", disabled: true }));
    const box = container.querySelector("[data-combobox]") as HTMLElement;
    expect(box.className).toContain("opacity-60");
    expect(box.hasAttribute("data-disabled")).toBe(true);
  });

  it("invalid marks the input aria-invalid and the box red", () => {
    mount(createElement(Combobox, { value: "", options: [], onChange: () => {}, ariaLabel: "W", invalid: true }));
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect((container.querySelector("[data-combobox]") as HTMLElement).className).toContain("border-destructive");
  });

  it("renders with no options and shows the empty label on open", () => {
    mount(createElement(Combobox, { value: "", options: [], onChange: () => {}, ariaLabel: "W", emptyLabel: "None yet" }));
    open();
    expect(document.body.textContent).toContain("None yet");
  });

  it("os-form css greys out hover on disabled and paints invalid red", () => {
    const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
    expect(css).toContain('[data-combobox]:hover:not([data-disabled])');
    expect(css).toContain('[data-combobox]:has(input[aria-invalid="true"])');
  });
});
