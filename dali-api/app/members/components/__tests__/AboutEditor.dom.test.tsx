// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { AboutEditor } from "~/members/components/MemberProfileView";
import type { ProfileMember } from "~/members/lib/profile-page.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = {
  id: "u1",
  firstName: "Mira",
  lastName: "Chen",
  daliEmail: "mira@dali.dartmouth.edu",
  dartmouthEmail: null,
  personalEmail: null,
  pronouns: null,
  handle: null,
  netId: null,
  major: null,
  classYear: null,
  hometown: null,
  currentLocation: null,
  birthday: null,
  dietaryRestrictions: null,
  phoneNumber: null,
  personalSite: null,
  githubUsername: null,
  linkedinUrl: null,
  timeZone: null,
} as unknown as ProfileMember;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

async function renderEditor(m: ProfileMember = member) {
  const Stub = createRoutesStub([{ path: "/", Component: () => createElement(AboutEditor, { member: m, onClose: () => {} }) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AboutEditor", () => {
  it("names every text field by its visible label", async () => {
    const Stub = createRoutesStub([{ path: "/", Component: () => createElement(AboutEditor, { member, onClose: () => {} }) }]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    const byLabel = (text: string) => {
      const label = [...container.querySelectorAll("label")].find((l) => l.textContent?.trim() === text);
      return label?.htmlFor ? container.querySelector(`[id="${label.htmlFor}"]`) : null;
    };
    const fields: Record<string, string> = {
      Pronouns: "pronouns",
      Handle: "handle",
      NetID: "netId",
      Major: "major",
      "Class year": "classYear",
      Hometown: "hometown",
      "Dietary restrictions": "dietaryRestrictions",
      Phone: "phoneNumber",
      "Personal site": "personalSite",
      "GitHub username": "githubUsername",
      "LinkedIn URL": "linkedinUrl",
    };
    for (const [label, name] of Object.entries(fields)) {
      expect(byLabel(label)?.getAttribute("name"), label).toBe(name);
    }
  });

  it("finds a time zone by typing and posts it", async () => {
    await renderEditor();
    const input = container.querySelector<HTMLInputElement>("input[role='combobox'][aria-label='Time zone']")!;
    expect(container.querySelector("select")).toBeNull();
    expect(input.value).toBe("Not set");
    act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "New Y");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const row = [...document.querySelectorAll<HTMLButtonElement>("button[role='option']")].find(
      (b) => b.textContent === "America/New York",
    );
    expect(row).toBeDefined();
    act(() => row!.click());
    const form = container.querySelector("form")!;
    expect(new FormData(form).getAll("timeZone")).toEqual(["America/New_York"]);
  });

  it("keeps Save and Cancel outside the scrolling field list", async () => {
    await renderEditor();
    const fields = container.querySelector("[data-testid='edit-profile-fields']")!;
    const footer = container.querySelector("[data-testid='edit-profile-footer']")!;
    expect(fields.className).toContain("overflow-y-auto");
    expect(fields.contains(footer)).toBe(false);
    expect(footer.textContent).toContain("Save");
    expect(footer.textContent).toContain("Cancel");
  });
});
