// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Segmented } from "./Segmented";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(value: "a" | "b", onChange = vi.fn(), fullWidth?: boolean, size?: "sm" | "md", pill?: boolean) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(Segmented<"a" | "b">, {
        value,
        onChange,
        ariaLabel: "Pick one",
        fullWidth,
        size,
        pill,
        options: [
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ],
      }),
    ),
  );
  return onChange;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const radios = () => Array.from(container.querySelectorAll<HTMLButtonElement>("[role='radio']"));

describe("Segmented", () => {
  it("is a named radiogroup with one radio per option", () => {
    mount("a");
    expect(container.querySelector("[role='radiogroup']")?.getAttribute("aria-label")).toBe("Pick one");
    expect(radios().map((r) => r.textContent)).toEqual(["Alpha", "Beta"]);
  });

  it("marks only the current value as checked", () => {
    mount("b");
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  });

  it("reports the clicked option", () => {
    const onChange = mount("a");
    act(() => radios()[1]!.click());
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("does not submit a surrounding form", () => {
    mount("a");
    expect(radios().every((r) => r.type === "button")).toBe(true);
  });

  it("sizes to its content by default", () => {
    mount("a");
    expect(container.querySelector("[role='radiogroup']")!.className).toContain("inline-flex");
    expect(radios().some((r) => r.className.includes("flex-1"))).toBe(false);
  });

  it("splits the full width evenly when fullWidth is set", () => {
    mount("a", vi.fn(), true);
    const group = container.querySelector("[role='radiogroup']")!;
    expect(group.className).toContain("w-full");
    expect(group.className).not.toContain("inline-flex");
    expect(radios().every((r) => r.className.includes("flex-1"))).toBe(true);
    expect(radios().every((r) => r.className.includes("px-1.5") && r.className.includes("whitespace-nowrap"))).toBe(true);
  });

  it("is square-cornered by default and fully rounded as a pill", () => {
    mount("a");
    expect(container.querySelector("[role='radiogroup']")!.className).toContain("rounded-lg");
    expect(radios().every((r) => r.className.includes("rounded-md"))).toBe(true);
    act(() => root.unmount());
    container.remove();
    mount("a", vi.fn(), false, undefined, true);
    expect(container.querySelector("[role='radiogroup']")!.className).toContain("rounded-full");
    expect(radios().every((r) => r.className.includes("rounded-full"))).toBe(true);
  });

  it("uses the small size by default and a larger one for md", () => {
    mount("a");
    expect(radios()[0]!.className).toContain("text-xs");
    expect(radios()[0]!.className).toContain("h-6");
    act(() => root.unmount());
    container.remove();
    mount("a", vi.fn(), false, "md");
    expect(radios().every((r) => r.className.includes("text-sm") && r.className.includes("h-7"))).toBe(true);
  });

  it("grows both sizes to a fingertip-sized height on touch screens", () => {
    mount("a");
    expect(radios()[0]!.className.split(" ")).toEqual(expect.arrayContaining(["touch:h-[40px]", "touch:text-sm"]));
    act(() => root.unmount());
    container.remove();
    mount("a", vi.fn(), false, "md");
    expect(radios().every((r) => r.className.split(" ").includes("touch:h-[40px]"))).toBe(true);
  });
});


describe("Segmented disabled option", () => {
  it("does not fire onChange for a disabled option and marks it disabled", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const onChange = vi.fn();
    act(() =>
      root.render(
        createElement(Segmented<"a" | "b">, {
          value: "a",
          onChange,
          ariaLabel: "Pick one",
          options: [
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta", disabled: true },
          ],
        }),
      ),
    );
    expect(radios()[1].disabled).toBe(true);
    act(() => radios()[1].click());
    expect(onChange).not.toHaveBeenCalled();
    expect(radios()[0].disabled).toBe(false);
  });
});

describe("Segmented icons", () => {
  it("draws an option's icon before its label without changing the label text", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const Icon = ({ className }: { className?: string }) => createElement("svg", { className, "data-icon": "1" });
    act(() =>
      root.render(
        createElement(Segmented<"a" | "b">, {
          value: "a",
          ariaLabel: "Pick one",
          options: [
            { value: "a", label: "Alpha", icon: Icon },
            { value: "b", label: "Beta" },
          ],
        }),
      ),
    );
    expect(radios()[0].querySelector("[data-icon]")).not.toBeNull();
    expect(radios()[0].textContent).toBe("Alpha");
    expect(radios()[1].querySelector("svg")).toBeNull();
  });
});

describe("Segmented choices that save right away", () => {
  function mountManual(onChange: (v: "a" | "b") => void, activation?: "auto" | "manual") {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(Segmented<"a" | "b">, {
          value: "a",
          onChange,
          ariaLabel: "Pick one",
          activation,
          options: [
            { value: "a", label: "Alpha", tone: "warning" },
            { value: "b", label: "Beta", tone: "warning", ariaLabel: "Beta, promotion" },
          ],
        }),
      ),
    );
  }
  const arrow = () =>
    act(() => {
      radios()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });

  it("moves focus without picking when activation is manual", () => {
    const onChange = vi.fn();
    mountManual(onChange, "manual");
    arrow();
    expect(document.activeElement).toBe(radios()[1]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("picks on arrow keys by default", () => {
    const onChange = vi.fn();
    mountManual(onChange);
    arrow();
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("tones and names only what the option asks for, never the picked one", () => {
    mountManual(vi.fn());
    expect(radios()[0].className).not.toContain("text-os-amber");
    expect(radios()[1].className).toContain("text-os-amber");
    expect(radios()[1].getAttribute("aria-label")).toBe("Beta, promotion");
  });
});
