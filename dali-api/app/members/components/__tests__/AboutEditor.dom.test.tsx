// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { ABOUT_FORM_ID, AboutEditor, SublineEditor } from "~/members/components/ProfileAboutEditor";
import { useCardSave } from "~/members/components/useCardSave";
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
  preferredEmail: null,
  majors: ["Computer Science", "Studio Art"],
  minors: [],
  currentLocationGeonameId: null,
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

function Editor({ m }: { m: ProfileMember }) {
  return createElement(AboutEditor, { member: m, save: useCardSave() });
}

async function renderEditor(m: ProfileMember = member) {
  const Stub = createRoutesStub([{ path: "/", Component: () => createElement(Editor, { m }) }]);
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
    await renderEditor();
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

  it("posts the chosen time zone, majors and primary email in one form, with no save buttons of its own", async () => {
    await renderEditor({ ...member, timeZone: "America/New_York", preferredEmail: "mira@dali.dartmouth.edu" });
    const form = container.querySelector("form")!;
    expect(form.id).toBe(ABOUT_FORM_ID);
    const sent = new FormData(form);
    expect(sent.getAll("timeZone")).toEqual(["America/New_York"]);
    expect(sent.get("majors")).toBe("Computer Science, Studio Art");
    expect(sent.get("preferredEmail")).toBe("mira@dali.dartmouth.edu");
    expect(container.textContent).not.toContain("Save");
  });

  it("sends every field the profile action saves, so saving never clears one", async () => {
    const Stub = createRoutesStub([
      { path: "/", Component: () => createElement("div", null, createElement(SublineEditor, { member }), createElement(Editor, { m: member })) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    const sent = new Set(new FormData(container.querySelector("form")!).keys());
    for (const name of [
      "firstName", "lastName", "pronouns", "handle", "majors", "minors", "classYear", "hometown", "currentLocation", "birthday",
      "dietaryRestrictions", "phoneNumber", "personalEmail", "preferredEmail", "githubUsername", "linkedinUrl", "personalSite", "timeZone", "netId",
    ]) {
      expect(sent.has(name), name).toBe(true);
    }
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
    const shown = [...container.querySelectorAll('form .items-start.min-h-9')].map((row) => row.querySelector("svg")!.innerHTML);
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
