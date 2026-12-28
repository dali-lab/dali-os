// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { ABOUT_FORM_ID, AboutEditor, SublineEditor } from "~/members/components/MemberProfileView";
import { LINK_ROWS, MAIN_ROWS, MORE_ROWS, ROW_ICON } from "~/members/components/profile-rows";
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
  majors: [],
  minors: [],
  preferredEmail: null,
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
      NetID: "netId",
      Majors: "majors",
      Minors: "minors",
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
    // The closed field is short ("ET"); the list rows keep the full name so zones stay tellable apart.
    expect(input.value).toBe("ET");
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
    const major = container.querySelector<HTMLInputElement>("input[name='majors']")!;
    expect(major.placeholder).toBe("Majors, separated by commas");
    expect(container.querySelector(`label[for='${major.id}']`)?.className).toContain("sr-only");
  });

  it("lists the card's lines in the card's order, each with the card's own icon", async () => {
    await renderEditor();
    const inner = (html: string) => html.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
    const shown = [...container.querySelectorAll('[data-testid="edit-profile-fields"] .items-start.min-h-9')].map((row) => row.querySelector("svg")!.innerHTML);
    const expected = [...MAIN_ROWS, ...MORE_ROWS, ...LINK_ROWS].map((f) => inner(renderToStaticMarkup(createElement(ROW_ICON[f]))));
    expect(shown).toEqual(expected);
  });

  it("edits pronouns and handle in the header line, as part of the same form", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(SublineEditor, { member: { ...member, pronouns: "she/her", handle: "mira" } as ProfileMember })));
    const pronouns = container.querySelector<HTMLInputElement>("input[name='pronouns']")!;
    const handle = container.querySelector<HTMLInputElement>("input[name='handle']")!;
    expect([pronouns.value, handle.value]).toEqual(["she/her", "mira"]);
    expect([pronouns.getAttribute("form"), handle.getAttribute("form")]).toEqual([ABOUT_FORM_ID, ABOUT_FORM_ID]);
    expect(container.querySelector(`label[for="${pronouns.id}"]`)?.textContent).toBe("Pronouns");
    expect(container.querySelector(`label[for="${handle.id}"]`)?.textContent).toBe("Handle");
  });
});
