// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EmailListEdit } from "~/members/components/ProfileAboutEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function mount(personalEmail: string | null, preferredEmail: string | null = null) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(EmailListEdit, { daliEmail: "ada@dali.dartmouth.edu", dartmouthEmail: null, personalEmail, preferredEmail }),
    ),
  );
}

const fields = () => container.querySelectorAll<HTMLInputElement>('input[name="personalEmail"]');

describe("EmailListEdit", () => {
  it("offers one personal email field, never a second the server would drop", () => {
    mount("ada@example.com");
    expect([...fields()].map((f) => f.value)).toEqual(["ada@example.com"]);
  });

  it("has no remove or add buttons: emptying the field removes the address", () => {
    mount("ada@example.com");
    expect(container.querySelector('[aria-label="Remove email"]')).toBeNull();
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("shows an empty field when there is no personal email", () => {
    mount(null);
    expect([...fields()].map((f) => f.value)).toEqual([""]);
    expect(fields()[0].placeholder).toBe("Personal email");
  });

  const primary = () => container.querySelector<HTMLInputElement>('input[name="preferredEmail"]')!.value;
  const radios = () => [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

  it("marks the primary address and posts it", () => {
    mount("ada@example.com", "ADA@example.com");
    expect(radios().map((r) => r.checked)).toEqual([false, true]);
    expect(primary()).toBe("ada@example.com");
    act(() => radios()[0].click());
    expect(primary()).toBe("ada@dali.dartmouth.edu");
  });

  it("follows the personal address while it is typed", () => {
    mount("ada@example.com", "ada@example.com");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(fields()[0], "ada@new.example.com");
      fields()[0].dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(primary()).toBe("ada@new.example.com");
  });

  it("leaves the primary address unset when none was chosen", () => {
    mount("ada@example.com");
    expect(primary()).toBe("");
  });
});
