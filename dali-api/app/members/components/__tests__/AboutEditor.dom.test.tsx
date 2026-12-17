// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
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
});
