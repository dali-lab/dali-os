// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ProfileIdCard, idCardChips, idCardLinks } from "../ProfileIdCard";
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
  majors: ["Computer Science"],
  minors: [],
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

  it("links only the links a member filled in, with no empty placeholders", async () => {
    await mount({ isSelf: true, onEditProfile: () => {} });
    expect(container.querySelector('a[aria-label="GitHub"]')?.getAttribute("href")).toBe("https://github.com/mira");
    expect(container.querySelectorAll('[aria-label="Links"] li')).toHaveLength(1);
    expect(labelled("Add ")).toEqual([]);
    expect(labelled("No ")).toEqual([]);
    expect(container.textContent).not.toContain("Add city");
  });

  it("leaves no empty links row above Edit when the member has no links", async () => {
    await mount({ member: { ...baseMember, githubUsername: null } as ProfileMember, onEditProfile: () => {} });
    expect(container.querySelector('[aria-label="Links"]')).toBeNull();
    expect(container.querySelector("div.min-h-9")).toBeNull();
  });

  it("gives the member and an admin the same Edit button", async () => {
    await mount({ onEditProfile: () => {} });
    expect(container.querySelector('[aria-label="Edit Mira\'s profile"]')?.textContent).toBe("Edit");
    act(() => root.unmount());
    container.remove();
    await mount({ isSelf: true, onEditProfile: () => {} });
    expect(container.querySelector('[aria-label="Edit your profile"]')?.textContent).toBe("Edit");
  });

  it("splits into two columns by the room it has, not the window, and only below the desktop layout", async () => {
    await mount({});
    const card = container.querySelector("aside")!;
    expect(card.className).toContain("@xl:max-lg:grid-cols-2");
    expect(card.className).not.toMatch(/(^|\s)sm:/);
  });

  it("presses in and shows a ring in the card's ink on every control, and holds still under reduced motion", async () => {
    await mount({
      member: { ...baseMember, linkedinUrl: "https://linkedin.com/in/mira" } as ProfileMember,
      groups: [{ id: "g1", name: "Mentors" }] as Parameters<typeof ProfileIdCard>[0]["groups"],
      onEditProfile: () => {},
    });
    const controls = [
      container.querySelector('[aria-label="Edit Mira\'s profile"]')!,
      container.querySelector('a[aria-label="LinkedIn"]')!,
      container.querySelector('a[href="/members/groups"]')!,
    ];
    for (const el of controls) {
      expect(el.className).toContain("motion-safe:active:scale-[0.98]");
      expect(el.className).toContain("focus-visible:ring-os-id-ink");
      expect(el.className).not.toMatch(/(^|\s)active:scale/);
      expect(el.className).toContain("transition-[color,opacity,scale,background-color]");
    }
  });

  it("names each icon link in a tip that says where it goes", async () => {
    await mount({
      member: { ...baseMember, linkedinUrl: "https://linkedin.com/in/mira", personalSite: "https://www.mira.design/work", phoneNumber: "603-555-0100" } as ProfileMember,
    });
    const tips: Record<string, string> = { GitHub: "GitHub: mira", LinkedIn: "LinkedIn", "Personal site": "mira.design", Phone: "Call 603-555-0100" };
    for (const [label, tip] of Object.entries(tips)) {
      const link = container.querySelector<HTMLElement>(`a[aria-label="${label}"]`)!;
      await act(async () => link.focus());
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(tip);
      await act(async () => link.blur());
      await act(async () => void (await new Promise((r) => setTimeout(r, 150))));
    }
  });

  it("falls back to a plain name when the personal site isn't a full address", () => {
    const [site] = idCardLinks({ ...baseMember, githubUsername: null, personalSite: "mira.design" } as ProfileMember);
    expect(site.tip).toBe("Personal site");
  });

  it("makes the email a mail link", async () => {
    await mount({});
    expect(container.querySelector('a[href="mailto:mira@dali.dartmouth.edu"]')?.className).toContain("hover:underline");
  });

  it("gives a hover to the group chip, which is a link, and none to the domain chip", async () => {
    await mount({ groups: [{ id: "g1", name: "Mentors" }] as Parameters<typeof ProfileIdCard>[0]["groups"] });
    const [domain, group] = container.querySelectorAll("ul[aria-label='Roles and groups'] li > *");
    expect(domain.tagName).toBe("SPAN");
    expect(domain.className).not.toContain("hover:");
    expect(group.className).toContain("hover:bg-os-id-chip-hover");
    await act(async () => (group as HTMLElement).focus());
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("See groups");
  });

  it("lights the whole line of an empty detail", async () => {
    await mount({ canEdit: true, onEditProfile: () => {} });
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "Add based in")!;
    expect(add.className).toContain("hover:bg-os-id-ink/10");
  });

  it("shows last active under the name, beside the handle", async () => {
    await mount({});
    const nameBlock = container.querySelector("h1")!.parentElement!;
    expect(nameBlock.textContent).toContain("Active 2 days ago");
  });

  it("holds the last-active line's height while presence loads, so the name doesn't jump when it arrives", async () => {
    await mount({ presenceLabel: null, presencePending: true });
    const placeholder = container.querySelector("h1")!.parentElement!.querySelector("p.invisible");
    expect(placeholder?.getAttribute("aria-hidden")).toBe("true");
    act(() => root.unmount());
    container.remove();
    await mount({ presenceLabel: null, presencePending: false });
    expect(container.querySelector("h1")!.parentElement!.querySelector("p.invisible")).toBeNull();
  });

  it("drops the DALI profile eyebrow", async () => {
    await mount({});
    expect(container.textContent).not.toContain("DALI profile");
  });
});

describe("ProfileIdCard worst-case text", () => {
  it("runs the full length of the column and scrolls only its details, keeping the actions in view", async () => {
    await mount({ isSelf: true, onEditProfile: () => {} });
    const card = container.querySelector("aside")!;
    // Ellie's rule: the profile sidebar is full length. Do not cap it to its content.
    expect(card.className).toContain("lg:h-[calc(100dvh-9.5rem)]");
    expect(card.className).toContain("lg:min-h-[480px]");
    expect(card.className).not.toContain("lg:max-h-");
    const body = container.querySelector("[data-testid='id-card-body']")!;
    expect(body.className).toContain("lg:overflow-y-auto");
    expect(body.className).toContain("lg:os-scroll-fade");
    const edit = container.querySelector("button[aria-label='Edit your profile']")!;
    expect(edit).not.toBeNull();
    expect(body.contains(edit)).toBe(false);
    // The photo and name stay put; only the details below them scroll.
    expect(body.contains(container.querySelector("h1"))).toBe(false);
    // Edit sits in the footer, after the scrolling region, so it rests at the card bottom.
    expect(body.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the extras behind a Show more toggle, shown only when something is filled in", async () => {
    await mount({ more: [{ field: "dietaryRestrictions", label: "Dietary", value: "Vegetarian" }] });
    expect(container.textContent).not.toContain("Vegetarian");
    const toggle = [...container.querySelectorAll("button")].find((b) => b.textContent === "Show more")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => toggle.click());
    expect(container.textContent).toContain("Dietary: Vegetarian");
    expect(toggle.textContent).toBe("Show less");
  });

  it("lists the details above the chips, so a long chip list can't push the email out of view", async () => {
    await mount({});
    const body = container.querySelector("[data-testid='id-card-body']")!;
    const email = [...body.querySelectorAll("li")].find((l) => l.textContent === "mira@dali.dartmouth.edu")!;
    const chips = body.querySelector("ul[aria-label='Roles and groups']")!;
    expect(email.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body.className).toContain("no-scrollbar");
  });

  it("names the details region and lets the keyboard reach it only when it scrolls", async () => {
    await mount({});
    const body = container.querySelector("[data-testid='id-card-body']")!;
    expect(body.hasAttribute("tabindex")).toBe(false);
    expect(body.hasAttribute("aria-label")).toBe(false);
    act(() => root.unmount());
    container.remove();
    let notify = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          notify = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    const sh = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === "id-card-body" ? 900 : 0;
    });
    const ch = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === "id-card-body" ? 400 : 0;
    });
    await mount({});
    act(() => notify());
    const capped = container.querySelector("[data-testid='id-card-body']")!;
    expect(capped.getAttribute("tabindex")).toBe("0");
    expect(capped.getAttribute("role")).toBe("region");
    expect(capped.getAttribute("aria-label")).toBe("Profile details");
    sh.mockRestore();
    ch.mockRestore();
    vi.unstubAllGlobals();
  });

  it("lets a long unbroken surname and handle wrap inside the card", async () => {
    const lastName = "Wolfeschlegelsteinhausenbergerdorff";
    await mount({ member: { ...baseMember, lastName, handle: "awolfeschlegelsteinhausenbergerdorff" } as ProfileMember });
    const h1 = container.querySelector("h1")!;
    expect(h1.textContent).toBe(`Mira ${lastName}`);
    expect(h1.className).toContain("wrap-anywhere");
    expect(h1.nextElementSibling?.className).toContain("wrap-anywhere");
  });

  it("puts a name with a very long word under the avatar at desktop, and hyphenates it", async () => {
    await mount({ member: { ...baseMember, lastName: "Wolfeschlegelsteinhausenbergerdorff" } as ProfileMember });
    const h1 = container.querySelector("h1")!;
    expect(h1.className).toContain("hyphens-auto");
    expect(h1.parentElement!.parentElement!.className).toContain("lg:flex-col");
    act(() => root.unmount());
    container.remove();
    await mount({});
    expect(container.querySelector("h1")!.parentElement!.parentElement!.className).not.toContain("lg:flex-col");
  });

  it("breaks a long detail only where it has to, not mid-word at every line end", async () => {
    await mount({ member: { ...baseMember, majors: ["Computer Science modified with Digital Arts"] } as ProfileMember });
    const major = [...container.querySelectorAll("li span")].find((s) => s.textContent === "Computer Science modified with Digital Arts")!;
    expect(major.className).toContain("wrap-anywhere");
    expect(major.className).not.toContain("break-all");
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

  it("puts the member's local time last on its line, so the clock changing width moves nothing after it", async () => {
    await mount({ member: { ...baseMember, timeZone: "America/New_York" } as ProfileMember });
    const clock = [...container.querySelectorAll("span.tabular-nums")].find((s) => s.textContent?.endsWith(" now"))!;
    expect(clock).toBeDefined();
    expect(clock.textContent).toMatch(/^\d{1,2}:\d{2}\s?[AP]M now$/);
    expect(clock.className).toContain("whitespace-nowrap");
    expect(clock.previousSibling?.textContent).toMatch(/ $/);
    expect(clock.nextSibling).toBeNull();
  });

  it("keeps the separator on the zone's line, so a wrapped clock never starts with a dot", async () => {
    await mount({ member: { ...baseMember, timeZone: "America/New_York" } as ProfileMember });
    const clock = [...container.querySelectorAll("span.tabular-nums")].find((s) => s.textContent?.endsWith(" now"))!;
    const line = clock.parentElement!.textContent!;
    expect(line).toMatch(/^ET\u00a0· \d{1,2}:\d{2}/);
    expect(line).not.toMatch(/ET ·/);
  });
});
