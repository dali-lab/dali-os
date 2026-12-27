// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

const { AttachFormField } = await import("../AnnouncementsPage");

const FORMS = [
  { id: "f-bids", name: "Project Bids Form 27W" },
  { id: "f-intent", name: "Intent to Work Form" },
  { id: "f-level", name: "Level Up Form" },
];

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: { forms?: typeof FORMS; formId?: string; onChange?: (id: string) => void }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(AttachFormField, {
        forms: props.forms ?? FORMS,
        formId: props.formId ?? "",
        onChange: props.onChange ?? (() => {}),
      }),
    ),
  );
}

const input = () => container.querySelector("input[role='combobox']") as HTMLInputElement;
const options = () => [...document.querySelectorAll("button[role='option']")] as HTMLButtonElement[];
const openLink = () =>
  [...container.querySelectorAll("a")].find((a) => a.textContent?.includes("Open form")) as HTMLAnchorElement | undefined;

function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    input().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    setter.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("AttachFormField", () => {
  it("searches forms by name and attaches the one picked", () => {
    const onChange = vi.fn();
    render({ onChange });
    expect(input().placeholder).toBe("Search forms");
    type("bids");
    expect(options().map((o) => o.textContent)).toEqual(["Project Bids Form 27W"]);
    act(() => options()[0].click());
    expect(onChange).toHaveBeenCalledWith("f-bids");
  });

  it("links the attached form so it can be checked in a new tab", () => {
    render({ formId: "f-bids" });
    expect(input().value).toBe("Project Bids Form 27W");
    const link = openLink()!;
    expect(link.getAttribute("href")).toBe("/forms/edit/f-bids");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noreferrer");
  });

  it("has no link until a form is attached, and removing it clears the choice", () => {
    const onChange = vi.fn();
    render({ onChange });
    expect(openLink()).toBeUndefined();
    act(() => root.unmount());
    container.remove();

    render({ formId: "f-level", onChange });
    act(() => (container.querySelector("[aria-label='Remove form']") as HTMLButtonElement).click());
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("is disabled when there are no published forms", () => {
    render({ forms: [] });
    expect(input().disabled).toBe(true);
    expect(input().placeholder).toBe("No published forms yet");
  });
});
