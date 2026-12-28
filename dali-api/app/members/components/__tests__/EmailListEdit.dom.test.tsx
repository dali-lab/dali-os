// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EmailListEdit } from "~/members/components/MemberProfileView";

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
      createElement(EmailListEdit, { daliEmail: "ada@dali.dartmouth.edu", dartmouthEmail: "ada@dartmouth.edu", personalEmail, preferredEmail }),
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

  it("posts the address marked primary, and leaves it unset until one is picked", () => {
    mount("ada@example.com");
    const primary = () => container.querySelector<HTMLInputElement>('input[name="preferredEmail"]')!.value;
    expect(primary()).toBe("");
    act(() => container.querySelector<HTMLInputElement>('[aria-label="Make ada@dartmouth.edu primary"]')!.click());
    expect(primary()).toBe("ada@dartmouth.edu");
  });

  it("follows the personal email as it is typed when that is the primary one", () => {
    mount("ada@example.com", "ADA@example.com");
    const input = fields()[0];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "ada@new.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector<HTMLInputElement>('input[name="preferredEmail"]')!.value).toBe("ada@new.com");
  });
});
