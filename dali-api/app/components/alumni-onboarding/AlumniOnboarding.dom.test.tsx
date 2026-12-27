// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { AlumniOnboarding, type OnboardingView } from "./AlumniOnboarding";
import { WALL_STORAGE_KEY } from "./Wall";
import { PIXEL_EVENT, type PixelRequest } from "~/components/pixel-transition/PixelTransition";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const data: OnboardingView = {
  userId: "u1",
  firstName: "Ada",
  fullName: "Ada Lovelace",
  classYear: 2024,
  majors: ["Computer Science", "Studio Art"],
  minors: ["Economics"],
  hometown: "Portland, Oregon",
  basedIn: {
    currentLocation: "Brooklyn, New York",
    currentLocationGeonameId: 5110302,
    currentLocationLat: 40.6,
    currentLocationCity: "Brooklyn",
    currentLocationRegion: "New York",
    currentLocationCountry: "United States",
  },
  linkedinUrl: "",
  personalSite: "",
  birthday: "",
  dietaryRestrictions: "",
  dali: { projectCount: 3, termCount: 6, projectNames: ["Habitat Map", "Hood Museum AR"], rolesLine: "Developer, then design lead" },
  dietaryConfirmed: false,
  roles: { options: [], selected: [], fixed: [], coreLine: null, rows: [] },
  jobs: [
    { id: "w1", position: "Product designer", company: "Spotify", location: "New York", startYear: null, endYear: null, current: true, startMonth: "", endMonth: null },
    { id: "w2", position: "Design intern", company: "Etsy", location: null, startYear: null, endYear: 2023, current: false, startMonth: "", endMonth: "2023-01" },
  ],
  funFact: "",
  outsideOfWork: "",
  askMeAbout: [],
  openTo: { coffeeChats: true, resumeReviews: false, mentoring: false, speaking: false },
  photoUrl: null,
  nameTag: { name: "Ada Lovelace '24", subtitle: "Product designer, Spotify" },
  worthALook: {
    connect: { title: "Alumni in New York", detail: "31 nearby on Map" },
    peers: { detail: "4 people who also worked on Habitat Map", to: "/community?project=p1" },
  },
  step: "email",
  labAnswered: 0,
  labTotal: 18,
  next: null,
  hasAvatar: false,
  contactEmail: {
    options: [
      { address: "ada@dali.dartmouth.edu", proven: true, current: true },
      { address: "ada@example.com", proven: false, current: false },
    ],
    preselected: "ada@dali.dartmouth.edu",
    pending: null,
  },
};

let container: HTMLDivElement;
let root: Root;
const mounted: { root: Root; container: HTMLDivElement }[] = [];
const posts: Record<string, string>[] = [];
let router: ReturnType<typeof createMemoryRouter>;

type Reply = unknown | ((fields: Record<string, string>) => unknown);

function mount(view: OnboardingView, reply: Reply = { ok: true }) {
  posts.length = 0;
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: createElement(AlumniOnboarding, { data: view }),
        action: async ({ request }) => {
          const fields = Object.fromEntries(await request.formData()) as Record<string, string>;
          posts.push(fields);
          return Response.json(typeof reply === "function" ? reply(fields) : reply);
        },
      },
      { path: "/alumni/welcome", element: createElement("p", null, "Avatar maker") },
      { path: "/alumni/lab", element: createElement("p", null, "In the lab") },
    ],
    { initialEntries: ["/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mounted.push({ root, container });
  act(() => root.render(createElement(RouterProvider, { router })));
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  for (const m of mounted.splice(0)) {
    act(() => m.root.unmount());
    m.container.remove();
  }
});

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;

async function click(label: string) {
  await act(async () => {
    button(label).click();
  });
}

const radio = (label: string) =>
  [...container.querySelectorAll('input[type="radio"]')].find((r) => r.closest("label")?.textContent?.includes(label)) as HTMLInputElement;

async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
}

async function typeCode(code: string) {
  const first = container.querySelector('input[autocomplete="one-time-code"]') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(first, code);
    first.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

const codeDigits = () =>
  ([...container.querySelectorAll('input[inputmode="numeric"]')] as HTMLInputElement[]).map((b) => b.value).join("");

async function toDetails() {
  await click("Continue");
}

describe("contact email step", () => {
  it("opens first, with the current address preselected and no way to skip it", () => {
    mount(data);
    const text = container.textContent ?? "";
    expect(text).toContain("Your email");
    expect(text).toContain("Sign-in codes and DALI OS updates go to this address. It can be changed later in settings.");
    expect(radio("ada@dali.dartmouth.edu").checked).toBe(true);
    expect(radio("ada@example.com").checked).toBe(false);
    expect(text).toContain("Use a different email");
    expect(button("Skip for now")).toBeUndefined();
  });

  it("keeps the current address and moves on", async () => {
    mount(data, { ok: true, status: "unchanged" });
    await click("Continue");
    expect(posts[0]).toEqual({ intent: "choose-contact-email", address: "ada@dali.dartmouth.edu" });
    expect(container.textContent).toContain("Check your details");
  });

  it("asks for the code when the chosen address is not confirmed yet, then moves on once it is entered", async () => {
    mount(data, (f: Record<string, string>) =>
      f.intent === "choose-contact-email" ? { ok: true, status: "code_sent", address: "ada@example.com" } : { ok: true, status: "switched" },
    );
    await act(async () => {
      radio("ada@example.com").click();
    });
    await click("Continue");
    expect(posts[0]).toEqual({ intent: "choose-contact-email", address: "ada@example.com" });
    expect(container.textContent).toContain("A 6-digit code went to ada@example.com");
    await typeCode("123456");
    expect(posts[1]).toEqual({ intent: "confirm-contact-email", address: "ada@example.com", code: "123456" });
    expect(container.textContent).toContain("Check your details");
  });

  it("opens on the code screen when a code is still waiting, after a reload", async () => {
    mount({ ...data, contactEmail: { ...data.contactEmail, pending: "ada@example.com" } }, { ok: true, status: "switched" });
    expect(container.textContent).toContain("A 6-digit code went to ada@example.com");
    await typeCode("123456");
    expect(posts[0]).toEqual({ intent: "confirm-contact-email", address: "ada@example.com", code: "123456" });
    expect(container.textContent).toContain("Check your details");
  });

  it("clears the code boxes after every wrong code, not just the first", async () => {
    mount(data, (f: Record<string, string>) =>
      f.intent === "choose-contact-email"
        ? { ok: true, status: "code_sent", address: "ada@example.com" }
        : { error: "That code didn't match. Check it and try again." },
    );
    await act(async () => {
      radio("ada@example.com").click();
    });
    await click("Continue");
    await typeCode("111111");
    expect(codeDigits()).toBe("");
    await typeCode("222222");
    expect(posts).toHaveLength(3);
    expect(codeDigits()).toBe("");
    expect(container.textContent).toContain("That code didn't match.");
  });

  it("drops a code error when going back to pick a different email", async () => {
    mount(data, (f: Record<string, string>) =>
      f.intent === "choose-contact-email"
        ? { ok: true, status: "code_sent", address: "ada@example.com" }
        : { error: "That code didn't match. Check it and try again." },
    );
    await act(async () => {
      radio("ada@example.com").click();
    });
    await click("Continue");
    await typeCode("111111");
    await click("Use a different email");
    expect(radio("ada@example.com")).toBeTruthy();
    expect(container.textContent).not.toContain("didn't match");
  });

  it("stays here and shows the error when the address is refused", async () => {
    mount(data, { error: "That email is on another DALI OS account. Ask DALI staff to merge them." });
    await click("Continue");
    expect(container.textContent).toContain("That email is on another DALI OS account.");
    expect(container.textContent).toContain("Your email");
  });

  it("takes a typed address under Use a different email", async () => {
    mount(data, { ok: true, status: "code_sent", address: "new@example.com" });
    await act(async () => {
      radio("Use a different email").click();
    });
    const input = container.querySelector('input[type="email"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(button("Continue").disabled).toBe(true);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "new@example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Continue");
    expect(posts[0]).toEqual({ intent: "choose-contact-email", address: "new@example.com" });
  });
});

describe("onboarding flow", () => {
  it("shows the prefilled rows on step 1", async () => {
    mount(data);
    await toDetails();
    const text = container.textContent ?? "";
    expect(text).not.toContain("Welcome back,");
    expect(text).toContain("Check your details");
    expect(text).toContain("Class of 2024");
    expect(text).toContain("Computer Science and Studio Art, Economics minor");
    expect(text).toContain("Brooklyn, New York");
    expect(text).not.toContain("LinkedIn");
    expect(text).toContain("3 projects, 6 terms");
    expect(text).toContain("Work history");
    expect(text).toContain("Product designer at Spotify");
    expect(text).toContain("Now");
    expect(text).toContain("Design intern at Etsy");
    expect(text).toContain("Until 2023");
    expect(text).not.toContain("Before that");
    expect(text).toContain("Your alumni profile starts from what DALI already has on record.");
    expect(text).not.toContain("Once DALI, always DALI");
    expect(text).not.toContain("of 18");
  });

  it("walks through interests and open-to, saving each step, then shows the finish", async () => {
    mount(data);
    await toDetails();
    posts.length = 0;
    await click("Continue");
    expect(posts[0]).toEqual({ intent: "advance" });
    expect(container.textContent).toContain("Step 2 of 3");

    await click("Grad school");
    await click("Next");
    expect(posts[1]).toMatchObject({ intent: "save-about", askMeAbout: '["Grad school"]' });
    expect(container.textContent).toContain("What are you open to?");

    expect(container.querySelector('input[aria-label="Partner referrals"]')).toBeNull();
    const mentor = container.querySelector('input[aria-label="Mentor a project"]') as HTMLInputElement;
    await act(async () => {
      mentor.click();
    });
    await click("Finish");
    expect(posts[2]).toEqual({ intent: "finish", coffeeChats: "on", mentoring: "on" });
    expect(container.textContent).toContain("Worth a look");
    expect(container.textContent).toContain("Ada Lovelace '24");
  });

  it("takes the birthday on step 2 as one MM/DD/YYYY box and saves it as an ISO date", async () => {
    mount(data);
    await toDetails();
    await click("Continue");
    const boxes = container.querySelectorAll('input[aria-label="Birthday"]');
    expect(boxes).toHaveLength(1);
    const box = boxes[0] as HTMLInputElement;
    expect(box.placeholder).toBe("MM/DD/YYYY");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(box, "04112003");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(box.value).toBe("04/11/2003");
    posts.length = 0;
    await click("Next");
    expect(posts[0]).toMatchObject({ intent: "save-about", birthday: "2003-04-11" });
  });

  it("keeps the alum on step 2 with an inline message when the birthday is not a real date", async () => {
    mount({ ...data, step: "about" });
    const box = container.querySelector('input[aria-label="Birthday"]') as HTMLInputElement;
    expect(container.querySelector('label[for="alumni-birthday"]')?.textContent).toBe("Birthday");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(box, "13452000");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    posts.length = 0;
    await click("Next");
    expect(posts).toHaveLength(0);
    expect(container.textContent).toContain("Step 2 of 3");
    expect(container.textContent).toContain("That date doesn't exist. Birthdays use MM/DD/YYYY.");
    await act(async () => {
      setter.call(box, "04112003");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).not.toContain("That date doesn't exist");
    await click("Next");
    expect(posts[0]).toMatchObject({ intent: "save-about", birthday: "2003-04-11" });
  });

  it("stays on the step and shows the error when a save is rejected", async () => {
    mount(data, (f: Record<string, string>) => (f.intent === "save-about" ? { error: "Pick up to 10 topics, 40 characters each." } : { ok: true }));
    await toDetails();
    await click("Continue");
    await click("Next");
    expect(container.textContent).toContain("Step 2 of 3");
    expect(container.textContent).toContain("Pick up to 10 topics, 40 characters each.");
  });

  it("goes back a step without saving", async () => {
    mount(data);
    await toDetails();
    await click("Continue");
    posts.length = 0;
    await click("Back");
    expect(container.textContent).toContain("Check your details");
    expect(posts).toHaveLength(0);
  });

  it("offers a way out on every step but the last, and no game link at the end", async () => {
    mount(data);
    const exit = () => [...container.querySelectorAll("a")].find((a) => a.textContent?.includes("Finish later"));
    expect(exit()?.getAttribute("href")).toBe("/");
    await toDetails();
    expect(exit()).toBeTruthy();
    await click("Continue");
    expect(exit()).toBeTruthy();
    await click("Next");
    expect(exit()).toBeTruthy();
    await click("Finish");
    expect(exit()).toBeUndefined();
    expect(container.textContent).toContain("The pixel lab");
  });

  it("shows the DALI record read-only and sends a correction from it", async () => {
    mount(data);
    await toDetails();
    posts.length = 0;
    const card = button("Report a correction").closest("div.rounded-os-card") as HTMLElement;
    expect([...card.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Report a correction"]);
    expect(card.textContent).toContain("3 projects, 6 terms");
    await click("Report a correction");
    const note = container.querySelector('textarea[name="note"]') as HTMLTextAreaElement;
    await act(async () => {
      note.value = "Also on Rauner Archive in 24W";
      (note.closest("form") as HTMLFormElement).requestSubmit();
    });
    expect(posts[0]).toEqual({ intent: "report-history", note: "Also on Rauner Archive in 24W" });
    expect(container.textContent).toContain("Sent to DALI staff");
    expect(button("Report a correction")).toBeUndefined();
  });

  it("edits majors and minors as lists in the class row", async () => {
    mount(data);
    await toDetails();
    posts.length = 0;
    await act(async () => {
      [...container.querySelectorAll("button")].find((b) => b.textContent === "Edit")!.click();
    });
    await click("Economics");
    await act(async () => {
      (container.querySelector('input[name="majors"]')!.closest("form") as HTMLFormElement).requestSubmit();
    });
    expect(posts[0]).toMatchObject({
      intent: "save-class",
      classYear: "2024",
      majors: '["Computer Science","Studio Art"]',
      minors: "[]",
    });
  });
});

const link = (label: string) =>
  [...container.querySelectorAll("a")].find((a) => a.textContent?.includes(label)) as HTMLAnchorElement | undefined;

describe("two ways in", () => {
  it.each([null, "lab"] as const)("opens for saved step %s", (step) => {
    mount({ ...data, step });
    const text = container.textContent ?? "";
    expect(text).toContain("Alumni profile");
    expect(text).toContain("Two ways to finish your profile");
    expect(text).toContain("Both ask the same few questions, and either one finishes the profile.");
    expect(text).toContain("Your details, a few things about you and what you are open to.");
    expect(text).toContain("A pixel avatar, a walk around the lab and Tim's questions.");
    expect(text).toContain("About 3 minutes");
    expect(text).not.toContain("Your email");
  });

  it("shows the lab time estimate before the lab is started and progress after", () => {
    mount({ ...data, step: null });
    expect(container.textContent).toContain("About 10 minutes");
    act(() => root.unmount());
    container.remove();
    mount({ ...data, step: "lab", labAnswered: 7 });
    expect(container.textContent).toContain("7 of 18 questions answered");
    expect(container.textContent).not.toContain("About 10 minutes");
  });

  it("submits choose-path=form and moves to Your email", async () => {
    mount({ ...data, step: null });
    await click("FormYour details, a few things about you and what you are open to.About 3 minutes");
    expect(posts[0]).toEqual({ intent: "choose-path", path: "form" });
    expect(container.textContent).toContain("Account");
    expect(container.textContent).toContain("Your email");
  });

  it.each([
    [false, "/alumni/welcome"],
    [true, "/alumni/lab"],
  ])("submits choose-path=lab and opens the lab path (avatar %s)", async (hasAvatar, path) => {
    mount({ ...data, step: null, hasAvatar, next: "/projects" });
    const card = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Pixel lab"))!;
    await act(async () => {
      card.click();
    });
    expect(posts[0]).toEqual({ intent: "choose-path", path: "lab" });
    expect(router.state.location.pathname).toBe(path);
    expect(router.state.location.search).toBe("?next=%2Fprojects");
  });

  it("stays put and shows the error when the choice is refused", async () => {
    mount({ ...data, step: null }, { error: "Unknown path." });
    const card = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Form"))!;
    await act(async () => {
      card.click();
    });
    expect(container.textContent).toContain("Unknown path.");
    expect(container.textContent).toContain("Two ways to finish your profile");
  });

  it("Back on Your email submits back-to-start and returns to Two ways in", async () => {
    mount(data);
    expect(container.textContent).toContain("Account");
    await click("Back");
    expect(posts[0]).toEqual({ intent: "back-to-start" });
    expect(container.textContent).toContain("Two ways to finish your profile");
  });
});

describe("entering the lab", () => {
  it("plays the pixel transition into the avatar maker from the Pixel lab card", async () => {
    const seen: PixelRequest[] = [];
    const onRequest = (e: Event) => {
      e.preventDefault();
      seen.push((e as CustomEvent<PixelRequest>).detail);
    };
    window.addEventListener(PIXEL_EVENT, onRequest);
    mount({ ...data, step: null, next: "/projects" });
    await act(async () => {
      [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Pixel lab"))!.click();
    });
    window.removeEventListener(PIXEL_EVENT, onRequest);
    expect(seen).toEqual([expect.objectContaining({ kind: "enter", to: "/alumni/welcome?next=%2Fprojects" })]);
  });
});

describe("seeding from the saved step", () => {
  it.each([
    ["email", "Your email"],
    ["details", "Check your details"],
    ["about", "A bit more about you"],
    ["openTo", "What are you open to?"],
  ] as const)("opens %s on the matching screen", (step, title) => {
    mount({ ...data, step });
    expect(container.textContent).toContain(title);
    expect(container.textContent).not.toContain("Two ways to finish your profile");
  });
});

describe("wall", () => {
  const placed = () => container.querySelectorAll('[data-placed="true"]').length;

  it("places 0, 0, 6, 12 and 15 blocks per screen and shows no count", () => {
    const counts: Record<string, number> = {};
    for (const step of [null, "email", "details", "about", "openTo"] as const) {
      mount({ ...data, step });
      counts[String(step)] = placed();
      expect(container.textContent).not.toMatch(/of 18|\b\d+ of \d+ blocks/);
      expect(container.querySelector('[aria-label="Profile progress"]')).toBeTruthy();
      act(() => root.unmount());
      container.remove();
    }
    expect(counts).toEqual({ null: 0, email: 0, details: 6, about: 12, openTo: 15 });
    mount(data);
  });
});

describe("wall across screens", () => {
  const placed = () => container.querySelectorAll('[data-placed="true"]').length;

  it("keeps tiles the invite page placed, and never drops below them on later screens", async () => {
    window.sessionStorage.setItem(WALL_STORAGE_KEY, JSON.stringify({ placed: 9, motifs: ["half", "flower"] }));
    mount({ ...data, step: null });
    expect(placed()).toBe(9);
    await act(async () => {
      [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Form"))!.click();
    });
    expect(container.textContent).toContain("Your email");
    expect(placed()).toBe(9);
    await click("Continue");
    expect(placed()).toBe(9);
    await click("Continue");
    expect(placed()).toBe(12);
  });

  it("puts the role family motif on the tiles the invite page placed", () => {
    window.sessionStorage.setItem(WALL_STORAGE_KEY, JSON.stringify({ placed: 2, motifs: ["half", "flower"] }));
    mount({ ...data, step: null });
    const first = container.querySelector('[data-wall-slot="0"] [class*="rounded-t-full"]');
    expect(first).toBeTruthy();
  });

  it("remembers the highest count in the tab, so going back never empties the wall", async () => {
    mount({ ...data, step: "details" });
    expect(placed()).toBe(6);
    await click("Continue");
    expect(placed()).toBe(12);
    await click("Back");
    expect(placed()).toBe(12);
    expect(JSON.parse(window.sessionStorage.getItem(WALL_STORAGE_KEY)!).placed).toBe(12);
  });

  it("drops new tiles in with a stagger and leaves the ones already there still", async () => {
    mount({ ...data, step: "details" });
    await click("Continue");
    const slot = (i: number) => container.querySelector(`[data-wall-slot="${i}"] > div`) as HTMLElement;
    expect(slot(2).className).not.toContain("animate-auth-tile-drop");
    expect(slot(6).className).toContain("motion-safe:animate-auth-tile-drop");
    expect(slot(7).style.animationDelay).not.toBe(slot(6).style.animationDelay);
  });
});

describe("finish without a block", () => {
  async function finish() {
    mount({ ...data, step: "openTo" });
    await click("Finish");
  }

  it("completes the wall, runs the wave and raises a profile card with no block", async () => {
    await finish();
    expect(container.querySelectorAll('[data-placed="true"]')).toHaveLength(18);
    expect(container.querySelectorAll("[data-wave]")).toHaveLength(18);
    const card = container.querySelector('[data-testid="profile-card"]')!;
    expect(card.textContent).toContain("Ada Lovelace '24");
    expect(card.textContent).toContain("Product designer, Spotify");
    expect(card.textContent).toContain("Brooklyn");
    expect(container.querySelector('[data-testid="finished-block"]')).toBeNull();
    expect(container.textContent).not.toContain("Your block sits");
  });

  it("fades the Worth a look rows in 60 ms apart, and cross-fades them under reduced motion", async () => {
    await finish();
    const rows = [...container.querySelectorAll<HTMLElement>("[data-done-row]")];
    expect(rows.map((r) => r.style.getPropertyValue("--d"))).toEqual(["700ms", "760ms", "820ms", "880ms"]);
    for (const r of rows) {
      expect(r.className).toContain("motion-safe:animate-auth-card-rise");
      expect(r.className).toContain("motion-reduce:animate-auth-fade");
    }
    const card = container.querySelector('[data-testid="profile-card"]')!;
    expect(card.className).toContain("motion-reduce:animate-auth-fade");
  });

  it("uses the solid primary button for Go to DALI OS", async () => {
    await finish();
    expect(link("Go to DALI OS")?.className).toContain("dali-btn--solid");
    expect(link("Edit profile")?.className).not.toContain("dali-btn--solid");
  });

  it("opens the pixel lab row through the pixel transition", async () => {
    const seen: PixelRequest[] = [];
    const onRequest = (e: Event) => {
      e.preventDefault();
      seen.push((e as CustomEvent<PixelRequest>).detail);
    };
    window.addEventListener(PIXEL_EVENT, onRequest);
    await finish();
    const open = [...container.querySelectorAll("a")].filter((a) => a.textContent === "Open").at(-1)!;
    await act(async () => {
      open.click();
    });
    window.removeEventListener(PIXEL_EVENT, onRequest);
    expect(seen).toEqual([expect.objectContaining({ kind: "enter", to: "/alumni/welcome" })]);
  });
});

describe("solid primary buttons", () => {
  it("renders Continue, Next and Finish with the solid fill", async () => {
    mount({ ...data, step: "details" });
    expect(button("Continue").className).toContain("dali-btn--solid");
    await click("Continue");
    expect(button("Next").className).toContain("dali-btn--solid");
    await click("Next");
    expect(button("Finish").className).toContain("dali-btn--solid");
  });

  it("keeps the solid fill on the email step Continue", () => {
    mount(data);
    expect(button("Continue").className).toContain("dali-btn--solid");
  });
});

describe("finish later and the done screen", () => {
  it("goes to next when it is a safe path and to the home page otherwise", () => {
    mount({ ...data, next: "/projects?tab=1" });
    expect(link("Finish later")?.getAttribute("href")).toBe("/projects?tab=1");
    act(() => root.unmount());
    container.remove();
    for (const bad of ["https://evil.example", "//evil.example", null]) {
      mount({ ...data, next: bad });
      expect(link("Finish later")?.getAttribute("href")).toBe("/");
      act(() => root.unmount());
      container.remove();
    }
    mount(data);
  });

  it("ends on Worth a look with the new copy and a pixel lab row", async () => {
    mount({ ...data, step: "openTo" });
    await click("Finish");
    const text = container.textContent ?? "";
    expect(text).toContain("These are based on your answers.");
    expect(text).toContain("Similar alumni");
    expect(text).not.toContain("People like you");
    expect(text).toContain("The pixel lab");
    expect(text).toContain("A pixel version of the lab that alumni can walk around");
    expect(link("Edit profile")).toBeTruthy();
    expect(text).not.toContain("Edit my profile");
    const opens = [...container.querySelectorAll("a")].filter((a) => a.textContent === "Open");
    expect(opens.map((a) => a.getAttribute("href"))).toContain("/alumni/welcome");
  });

  it("has dropped the old labels", async () => {
    mount({ ...data, step: "details" });
    const text = container.textContent ?? "";
    expect(text).not.toContain("Looks good");
    expect(text).not.toContain("Anything off?");
    expect(text).toContain("Report a correction");
  });
});

describe("roles on record", () => {
  const roles = {
    options: [
      { id: "d1", label: "Design" },
      { id: "d2", label: "Development" },
      { id: "d3", label: "Product" },
    ],
    selected: ["d1"],
    fixed: ["d1"],
    coreLine: "Core, 24S to 26S",
    rows: [
      { projectId: "p8", name: "Habitat Map", terms: ["20F"], domainId: null, role: "Design", editable: false },
      { projectId: "p9", name: "Rauner Archive", terms: ["20F", "21W"], domainId: null, role: null, editable: true },
    ],
  };

  it("asks the overall roles first, with the roles on record selected and Core fixed", () => {
    mount({ ...data, step: "details", roles });
    const text = container.textContent ?? "";
    expect(text).toContain("Which roles did you have at DALI?");
    const chips = [...container.querySelectorAll("button[aria-pressed]")] as HTMLButtonElement[];
    const byLabel = (l: string) => chips.find((c) => c.textContent === l)!;
    expect(byLabel("Core").disabled).toBe(true);
    expect(byLabel("Core").title).toBe("On record at DALI.");
    expect(byLabel("Design").getAttribute("aria-pressed")).toBe("true");
    expect(byLabel("Design").disabled).toBe(true);
    expect(byLabel("Design").title).toBe("On record at DALI.");
    expect(byLabel("Design").className).not.toContain("opacity-50");
    expect(byLabel("Development").title).toBe("");
    expect(byLabel("Development").getAttribute("aria-pressed")).toBe("false");
    expect(text).toContain("Core, 24S to 26S");
  });

  it("saves the overall roles when a chip is toggled", async () => {
    mount({ ...data, step: "details", roles });
    await click("Development");
    expect(posts).toContainEqual({ intent: "save-roles", domainIds: '["d1","d2"]' });
  });

  it("lists every project with its term, shows a fixed role as text and a picker for the unset one", () => {
    mount({ ...data, step: "details", roles });
    const text = container.textContent ?? "";
    expect(text).toContain("Habitat Map");
    expect(text).toContain("Rauner Archive");
    expect(text).toContain("20F, 21W");
    expect(container.querySelectorAll('[aria-label="Your role on Habitat Map"]')).toHaveLength(0);
    expect(container.querySelectorAll('[aria-label="Your role on Rauner Archive"]').length).toBeGreaterThan(0);
    expect(text).not.toContain("What did you do on each?");
  });

  it("offers only the picked roles, not sure and something else on a project, and saves the pick", async () => {
    mount({ ...data, step: "details", roles: { ...roles, selected: ["d1", "d2"] } });
    const trigger = container.querySelector('[aria-label="Your role on Rauner Archive"]') as HTMLElement;
    await act(async () => {
      trigger.click();
    });
    const labels = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(labels).toEqual(expect.arrayContaining(["Design", "Development", "Not sure", "Something else"]));
    const option = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === "Development") as HTMLElement;
    await act(async () => {
      option.click();
    });
    expect(posts).toContainEqual({ intent: "set-role", projectId: "p9", domainId: "d2" });
    expect(button("Continue").disabled).toBe(false);
  });

  const openPicker = async (label: string) => {
    await act(async () => {
      (container.querySelector(`[aria-label="${label}"]`) as HTMLElement).click();
    });
    return [...document.querySelectorAll('[role="option"]')] as HTMLElement[];
  };

  it("lists only the roles not already offered under Something else", async () => {
    mount({ ...data, step: "details", roles: { ...roles, selected: ["d1", "d2"] } });
    const first = await openPicker("Your role on Rauner Archive");
    await act(async () => {
      first.find((o) => o.textContent === "Something else")!.click();
    });
    const all = await openPicker("Any role on Rauner Archive");
    expect(all.map((o) => o.textContent)).toEqual(["Product"]);
  });

  it("drops Something else once every role is picked", async () => {
    mount({ ...data, step: "details", roles: { ...roles, selected: ["d1", "d2", "d3"] } });
    const labels = (await openPicker("Your role on Rauner Archive")).map((o) => o.textContent);
    expect(labels).toEqual(["Design", "Development", "Product", "Not sure"]);
  });

  it("names up to four projects in the At DALI line and counts the rest", () => {
    const projectNames = ["Seabird", "Pulse", "Nudg", "Relm", "Whiteboard", "Discovery"];
    mount({ ...data, step: "details", roles, dali: { ...data.dali, projectNames } });
    expect(container.textContent).toContain("Seabird, Pulse, Nudg, Relm and 2 more");
  });

  it("opens the correction box right under the link and drops the Close and Cancel duplicate", async () => {
    mount({ ...data, step: "details", roles });
    await click("Report a correction");
    expect(container.querySelector('textarea[name="note"]')).toBeTruthy();
    expect(button("Close")).toBeUndefined();
  });
});

describe("work history and based in", () => {
  it("shows Cancel only in the based in editor", async () => {
    mount({ ...data, step: "details" });
    const edits = [...container.querySelectorAll("button")].filter((b) => b.textContent === "Edit");
    await act(async () => {
      edits[1].click();
    });
    expect(button("Close")).toBeUndefined();
    expect(button("Cancel")).toBeTruthy();
  });

  it("offers the resume import and adding a job under Work history", () => {
    mount({ ...data, step: "details" });
    expect(button("Import from resume")).toBeTruthy();
    expect(button("Add a job")).toBeTruthy();
  });

  it("sets autocomplete hints on the job fields so a password manager leaves them alone", async () => {
    mount({ ...data, step: "details" });
    await click("Add a job");
    expect((container.querySelector('input[name="company"]') as HTMLInputElement).autocomplete).toBe("organization");
    expect((container.querySelector('input[name="position"]') as HTMLInputElement).autocomplete).toBe("organization-title");
  });

  it("says majors are not added yet under Class when none are on record", () => {
    mount({ ...data, step: "details", majors: [], minors: [] });
    expect(container.textContent).toContain("Majors not added yet");
  });
});

describe("step 2 fields", () => {
  it("rejects a LinkedIn link that is not a profile before saving", async () => {
    mount({ ...data, step: "about", linkedinUrl: "https://example.com/ada" });
    posts.length = 0;
    await click("Next");
    expect(posts).toHaveLength(0);
    expect(container.textContent).toContain("Use a LinkedIn profile link like linkedin.com/in/your-name.");
  });

  it("saves dietary choices as chips joined with commas", async () => {
    mount({ ...data, step: "about" });
    await click("Vegan");
    await click("Gluten-free");
    posts.length = 0;
    await click("Next");
    expect(posts[0]).toMatchObject({ intent: "save-about", dietaryRestrictions: "Vegan, Gluten-free" });
  });

  it("tells the server None was chosen only when the None chip is on", async () => {
    mount({ ...data, step: "about" });
    posts.length = 0;
    await click("Next");
    expect(posts[0]).not.toHaveProperty("dietaryNone");
    mount({ ...data, step: "about" });
    await click("None");
    posts.length = 0;
    await click("Next");
    expect(posts[0]).toMatchObject({ dietaryRestrictions: "", dietaryNone: "on" });
  });

  it("keeps None exclusive, so choosing it clears the other chips", async () => {
    mount({ ...data, step: "about" });
    await click("Vegan");
    await click("None");
    posts.length = 0;
    await click("Next");
    expect(posts[0]).toMatchObject({ dietaryRestrictions: "" });
    expect(button("Vegan")).toBeUndefined();
  });
});
