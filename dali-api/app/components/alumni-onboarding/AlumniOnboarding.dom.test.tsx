// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { AlumniOnboarding, type OnboardingView } from "./AlumniOnboarding";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const data: OnboardingView = {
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
  legacyProjects: [],
  roleOptions: [],
  now: { id: "w1", position: "Product designer", company: "Spotify", location: "New York", year: null },
  before: { id: "w2", position: "Design intern", company: "Etsy", location: null, year: 2023 },
  funFact: "",
  outsideOfWork: "",
  askMeAbout: [],
  openTo: { coffeeChats: true, resumeReviews: false, partnerReferrals: false, mentoring: false, speaking: false },
  photoUrl: null,
  blockId: "t4",
  nameTag: { name: "Ada Lovelace '24", subtitle: "Product designer, Spotify" },
  worthALook: {
    connect: { title: "Alumni in New York", detail: "31 nearby on Map" },
    peers: { detail: "4 people who also worked on Habitat Map" },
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
  },
};

let container: HTMLDivElement;
let root: Root;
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
  act(() => root.render(createElement(RouterProvider, { router })));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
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
    mount(data, { ok: true, status: "code_sent", address: "ada@example.com" });
    await act(async () => {
      radio("ada@example.com").click();
    });
    await click("Continue");
    expect(posts[0]).toEqual({ intent: "choose-contact-email", address: "ada@example.com" });
    expect(container.textContent).toContain("A 6-digit code went to ada@example.com");
    expect(container.querySelectorAll('input[inputmode="numeric"], input[autocomplete="one-time-code"]').length).toBeGreaterThan(0);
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
    expect(text).toContain("Welcome back,");
    expect(text).toContain("Check your details");
    expect(text).toContain("Class of 2024");
    expect(text).toContain("Computer Science and Studio Art, Economics minor");
    expect(text).toContain("Brooklyn, New York");
    expect(text).not.toContain("LinkedIn");
    expect(text).toContain("3 projects, 6 terms");
    expect(text).toContain("Developer, then design lead");
    expect(text).toContain("Product designer at Spotify");
    expect(text).toContain("Design intern at Etsy, 2023");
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

    const partner = container.querySelector('input[aria-label="Partner referrals"]') as HTMLInputElement;
    await act(async () => {
      partner.click();
    });
    await click("Finish");
    expect(posts[2]).toEqual({ intent: "finish", coffeeChats: "on", partnerReferrals: "on" });
    expect(container.textContent).toContain("You're all set,");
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

describe("roles missing on record", () => {
  const legacy = {
    legacyProjects: [
      { projectId: "p9", name: "Rauner Archive", terms: ["20F", "21W"] },
      { projectId: "p8", name: "Hood AR", terms: ["21S"] },
    ],
    roleOptions: [
      { id: "d1", label: "Design" },
      { id: "d2", label: "Development" },
    ],
  };

  it("shows no role prompt when every project has a role", () => {
    mount({ ...data, step: "details" });
    expect(container.textContent).not.toContain("What did you do on each?");
    expect(container.textContent).toContain("Developer, then design lead");
  });

  it("asks what they did on each project, with its terms and a picker", () => {
    mount({ ...data, step: "details", ...legacy });
    const text = container.textContent ?? "";
    expect(text).toContain("Not on record yet. What did you do on each?");
    expect(text).toContain("Rauner Archive");
    expect(text).toContain("20F, 21W");
    expect(text).toContain("Hood AR");
    expect(container.querySelectorAll('[aria-label="Your role on Rauner Archive"]').length).toBeGreaterThan(0);
    expect((text.match(/Pick a role/g) ?? []).length).toBe(2);
  });

  it("drops the no-roles line when every role is missing", () => {
    mount({ ...data, step: "details", ...legacy, dali: { ...data.dali, rolesLine: "" } });
    expect(container.textContent).not.toContain("No roles on record");
  });

  it("saves a pick right away with the set-role intent and never blocks Continue", async () => {
    mount({ ...data, step: "details", ...legacy });
    const trigger = container.querySelector('[aria-label="Your role on Rauner Archive"]') as HTMLElement;
    await act(async () => {
      trigger.click();
    });
    const option = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("Design")) as HTMLElement;
    await act(async () => {
      option.click();
    });
    expect(posts).toContainEqual({ intent: "set-role", projectId: "p9", domainId: "d1" });
    expect(button("Continue").disabled).toBe(false);
  });
});
