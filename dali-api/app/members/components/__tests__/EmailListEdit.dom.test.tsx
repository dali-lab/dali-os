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

function mount(personalEmail: string | null) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(EmailListEdit, { daliEmail: "ada@dali.dartmouth.edu", dartmouthEmail: null, personalEmail }),
    ),
  );
}

const fields = () => container.querySelectorAll<HTMLInputElement>('input[name="personalEmail"]');
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

describe("EmailListEdit", () => {
  it("offers one personal email field, never a second the server would drop", () => {
    mount("ada@example.com");
    expect([...fields()].map((f) => f.value)).toEqual(["ada@example.com"]);
    expect(button("Add email")).toBeUndefined();
  });

  it("clears the personal email on remove and adds back an empty field", () => {
    mount("ada@example.com");
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Remove email"]')!.click());
    expect(fields()).toHaveLength(0);
    act(() => button("Add email")!.click());
    expect([...fields()].map((f) => f.value)).toEqual([""]);
    expect(button("Add email")).toBeUndefined();
  });

  it("starts with just the add button when there is no personal email", () => {
    mount(null);
    expect(fields()).toHaveLength(0);
    expect(button("Add email")).toBeDefined();
  });
});
