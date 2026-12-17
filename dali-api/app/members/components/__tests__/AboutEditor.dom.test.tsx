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
    const row = [...document.querySelectorAll<HTMLButtonElement>("button[role='option']")].find((b) =>
      b.textContent?.startsWith("Eastern Time · New York (UTC-"),
    );
    expect(row).toBeDefined();
    act(() => row!.click());
    const form = container.querySelector("form")!;
    expect(new FormData(form).getAll("timeZone")).toEqual(["America/New_York"]);
    expect(input.value).toMatch(/^Eastern Time · New York \(UTC-[45]\)$/);
  });

  it("finds a time zone by the names people search for, not just its id", async () => {
    await renderEditor();
    const input = container.querySelector<HTMLInputElement>("input[role='combobox'][aria-label='Time zone']")!;
    act(() => input.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    const search = (q: string) => {
      act(() => {
        setter.call(input, q);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      return [...document.querySelectorAll<HTMLButtonElement>("button[role='option']")].map((b) => b.textContent ?? "");
    };
    expect(search("Eastern").some((t) => t.startsWith("Eastern Time · New York"))).toBe(true);
    expect(search("Pacific Time").some((t) => t.startsWith("Pacific Time · Los Angeles"))).toBe(true);
    expect(search("Kolkata").some((t) => t.startsWith("India Standard Time"))).toBe(true);
    expect(search("Kyiv").length).toBeGreaterThan(0);
    expect(search("Beijing").some((t) => t.startsWith("China Standard Time"))).toBe(true);
    expect(search("America/Chicago").some((t) => t.startsWith("Central Time · Chicago"))).toBe(true);
  });

  it("sets the fields as faint inset wells, and leaves Save and Cancel to the card footer", async () => {
    await renderEditor();
    const fields = container.querySelector("[data-testid='edit-profile-fields']")!;
    expect(fields.className).toContain("os-profile-form");
    expect(container.querySelector("form")!.id).toBe("profile-about-form");
    expect(container.textContent).not.toContain("Save");
  });

  it("edits in place: no dialog, and every field is named for screen readers without a visible label column", async () => {
    await renderEditor();
    expect(container.querySelector("[role='dialog']")).toBeNull();
    const major = container.querySelector<HTMLInputElement>("input[name='major']")!;
    expect(major.placeholder).toBe("Major");
    expect(container.querySelector(`label[for='${major.id}']`)?.className).toContain("sr-only");
  });
});
