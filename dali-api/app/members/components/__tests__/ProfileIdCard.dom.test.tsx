// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ProfileIdCard, idCardChips } from "../ProfileIdCard";
import type { ProfileMember } from "~/members/lib/profile-page.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const baseMember = {
  id: "u1",
  firstName: "Mira",
  lastName: "Chen",
  daliEmail: "mira@dali.dartmouth.edu",
  dartmouthEmail: null,
  personalEmail: null,
  pronouns: "she/her",
  handle: "mirachen",
  classYear: 2027,
  gradProgram: null,
  major: "Computer Science",
  hometown: null,
  currentLocation: null,
  githubUsername: "mira",
  linkedinUrl: null,
  personalSite: null,
  phoneNumber: null,
  timeZone: null,
  domainEligibilities: [{ id: "e1", level: "P2", domain: { id: "d1", displayName: "Engineering" } }],
} as unknown as ProfileMember;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(props: Partial<Parameters<typeof ProfileIdCard>[0]>) {
  const all: Parameters<typeof ProfileIdCard>[0] = {
    member: baseMember,
    photoUrlResolved: null,
    canEdit: false,
    isSelf: false,
    isStaff: false,
    isAlumni: false,
    groups: [],
    showNewBadge: false,
    showBirthday: false,
    presenceState: null,
    presenceLabel: "Active 2 days ago",
    ...props,
  };
  const Stub = createRoutesStub([{ path: "/", Component: () => createElement(ProfileIdCard, all) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

const labelled = (prefix: string) =>
  Array.from(container.querySelectorAll("[aria-label]"))
    .map((el) => el.getAttribute("aria-label"))
    .filter((l) => l?.startsWith(prefix));

describe("ProfileIdCard", () => {
  it("shows name, pronouns with handle, and the member's details", async () => {
    await mount({});
    const text = container.textContent ?? "";
    expect(text).toContain("Mira Chen");
    expect(text).toContain("she/her · @mirachen");
    expect(text).toContain("Computer Science");
    expect(text).toContain("Class of 2027");
    expect(text).toContain("mira@dali.dartmouth.edu");
    expect(text).toContain("Active 2 days ago");
  });

  it("links the ones a member filled in and shows the rest as empty rings to visitors", async () => {
    await mount({});
    expect(container.querySelector('a[aria-label="GitHub"]')?.getAttribute("href")).toBe("https://github.com/mira");
    expect(labelled("Add ")).toEqual([]);
    expect(labelled("No ")).toEqual(["No LinkedIn", "No Personal site", "No Phone"]);
  });

  it("offers to add missing links and a city on your own card", async () => {
    await mount({ isSelf: true, onEditProfile: () => {} });
    expect(labelled("Add ")).toEqual(["Add LinkedIn", "Add Personal site", "Add Phone"]);
    expect(container.textContent).toContain("Add city");
  });

  it("gives an admin a pencil to edit someone else's card, and the member an Edit pill", async () => {
    await mount({ onEditProfile: () => {} });
    expect(container.querySelector('[aria-label="Edit Mira\'s profile"]')).not.toBeNull();
    act(() => root.unmount());
    container.remove();
    await mount({ isSelf: true, onEditProfile: () => {} });
    expect([...container.querySelectorAll("button")].some((b) => b.textContent === "Edit")).toBe(true);
  });

  it("does not offer Add city on someone else's card", async () => {
    await mount({});
    expect(container.textContent).not.toContain("Add city");
  });
});

describe("idCardChips", () => {
  it("shows a status and a group with the same name once", () => {
    const chips = idCardChips({ member: baseMember, groups: [{ id: "g", name: "Alumni" }] as never, isStaff: false, isAlumni: true });
    expect(chips.map((c) => c.label)).toEqual(["Engineering · P2", "Alumni"]);
  });

  it("lists each domain with its level, then staff, alumni, program and groups", () => {
    const chips = idCardChips({
      member: { ...baseMember, gradProgram: "Thayer" } as ProfileMember,
      groups: [{ id: "g1", name: "Hiring team" }] as never,
      isStaff: true,
      isAlumni: true,
    });
    expect(chips.map((c) => c.label)).toEqual(["Engineering · P2", "Staff", "Alumni", "Thayer", "Hiring team"]);
    expect(chips.at(-1)?.href).toBe("/members/groups");
  });
});
