// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { InviteLanding, INVITE_PHOTO, type InviteLandingData } from "./InviteLanding";
import { WALL_STORAGE_KEY } from "./Wall";
import type { InviteHistory, InviteTerm } from "~/alumni/lib/alumni-onboarding";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CODES = ["20W", "20S", "20F", "21W", "21S", "21F", "22W", "22S", "22F", "23W", "23S", "23F", "24W", "24S"];
const families = ["development", "design", "product", "core", "other"] as const;

function history(terms: number, extra: Partial<InviteHistory> = {}): InviteHistory {
  const list: InviteTerm[] = CODES.slice(0, terms).map((code, i) => ({
    code,
    family: families[i % families.length],
    projects: [`Project ${i}`],
    role: "Design",
  }));
  return {
    classYear: 2022,
    projectCount: terms,
    projectNames: list.map((t) => t.projects[0]),
    terms: list,
    ...extra,
  };
}

const valid = (terms: number, extra: Partial<Extract<InviteLandingData, { status: "valid" }>> = {}, h = history(terms)): InviteLandingData => ({
  status: "valid",
  firstName: "Jai",
  history: h,
  signedInAs: null,
  ...extra,
});

let container: HTMLDivElement;
let root: Root;
const posts: Record<string, string>[] = [];

function mount(data: InviteLandingData, requested = false) {
  posts.length = 0;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: createElement(InviteLanding, { data, requested, submitting: false }),
        action: async ({ request }) => {
          posts.push(Object.fromEntries(await request.formData()) as Record<string, string>);
          return null;
        },
      },
      { path: "/login", element: createElement("p", null, "Sign in") },
    ],
    { initialEntries: ["/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(RouterProvider, { router })));
  return router;
}

function reducedMotion(reduced: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduced && q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
}

beforeEach(() => {
  window.sessionStorage.clear();
  reducedMotion(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const tiles = () => [...container.querySelectorAll<HTMLElement>("[data-strip-tile]")];
const labels = () => [...container.querySelectorAll("ol li")].map((li) => li.textContent);
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;

describe("valid invite", () => {
  it("greets by name and class and says where the profile starts", () => {
    mount(valid(3));
    const text = container.textContent ?? "";
    expect(text).toContain("Class of 2022 · Alumni");
    expect(container.querySelector("h1")?.textContent).toBe("Welcome back to DALI, Jai.");
    expect(text).toContain("Your alumni profile starts from the projects and roles DALI has on record.");
    expect(text).toContain("Your time at DALI");
    expect(text).toContain("3 projects · 20W to 20F");
    expect(text).not.toContain("Dartmouth's experiential learning lab");
  });

  it("names up to four projects, then how many more", () => {
    mount(valid(6));
    expect(container.textContent).toContain("Project 0, Project 1, Project 2, Project 3 and 2 more");
  });

  it("says Alumni alone when there is no class year", () => {
    mount(valid(2, {}, history(2, { classYear: null })));
    expect(container.textContent).toContain("Alumni");
    expect(container.textContent).not.toContain("Class of");
  });

  it("offers a solid Continue as button and a link to sign in with another account", () => {
    mount(valid(2));
    expect(button("Continue as Jai").className).toContain("dali-btn--solid");
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Sign in with a different account");
    expect(link?.getAttribute("href")).toBe("/login");
  });

  it("has the logo, the Technigala photo with its caption and credit, and the tile wall on the left", () => {
    mount(valid(2));
    expect(container.querySelector("aside")?.textContent).toContain("dali.os");
    const photo = container.querySelector("aside img") as HTMLImageElement;
    expect(photo.getAttribute("src")).toBe(INVITE_PHOTO.src);
    expect(photo.alt).toBe("The DALI letters signed by members at Technigala");
    expect(container.querySelector("figcaption")?.textContent).toBe(`${INVITE_PHOTO.caption} · ${INVITE_PHOTO.credit}`);
    expect(container.querySelectorAll("aside [data-wall-slot]")).toHaveLength(18);
    expect(container.querySelectorAll("aside [data-placed='true']")).toHaveLength(0);
    expect(container.querySelector("aside")?.className).toContain("sticky");
    expect(container.querySelector("aside")?.className).toContain("h-screen");
  });

  it("starts the wall empty even when an earlier visit left tiles in the tab", () => {
    window.sessionStorage.setItem(WALL_STORAGE_KEY, JSON.stringify({ placed: 9, motifs: [] }));
    mount(valid(2));
    expect(container.querySelectorAll("aside [data-placed='true']")).toHaveLength(0);
  });

  it("shows no strip when nothing is on record", () => {
    mount(valid(0));
    expect(container.textContent).not.toContain("Your time at DALI");
    expect(button("Continue as Jai")).toBeTruthy();
  });

  it("posts the continue when pressed, and writes the strip into the wall first", async () => {
    mount(valid(3));
    await act(async () => {
      button("Continue as Jai").click();
    });
    expect(posts).toHaveLength(1);
    const stored = JSON.parse(window.sessionStorage.getItem(WALL_STORAGE_KEY)!);
    expect(stored.placed).toBe(3);
    expect(stored.motifs).toEqual(["dot", "flower", "ring"]);
  });

  it("flies the strip tiles into the first wall slots before posting when motion is allowed", async () => {
    reducedMotion(false);
    const animated: Element[] = [];
    Element.prototype.animate = function (this: Element) {
      animated.push(this);
      return { finished: Promise.resolve() } as unknown as Animation;
    };
    mount(valid(3));
    await act(async () => {
      button("Continue as Jai").click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(animated.map((el) => el.getAttribute("data-strip-tile"))).toEqual(["0", "1", "2"]);
    expect(posts).toHaveLength(1);
    delete (Element.prototype as { animate?: unknown }).animate;
  });
});

describe("term strip", () => {
  const sizes = () => [...new Set(tiles().map((t) => t.style.width))];

  it("is one 60px labeled tile for a single term", () => {
    mount(valid(1));
    expect(tiles()).toHaveLength(1);
    expect(sizes()).toEqual(["60px"]);
    expect(labels()).toEqual(["20W"]);
  });

  it("keeps 60px tiles and every label at 7 terms", () => {
    mount(valid(7));
    expect(tiles()).toHaveLength(7);
    expect(sizes()).toEqual(["60px"]);
    expect(labels()).toEqual(CODES.slice(0, 7));
  });

  it("shrinks 12 terms to one row of 35px tiles and labels only the first and last", () => {
    mount(valid(12));
    expect(tiles()).toHaveLength(12);
    expect(sizes()).toEqual(["35px"]);
    const shown = labels().filter(Boolean);
    expect(shown).toEqual(["20W", "23F"]);
  });

  it("shows the latest 12 past 12 terms", () => {
    mount(valid(14));
    expect(tiles()).toHaveLength(12);
    expect(labels().filter(Boolean)).toEqual(["20F", "24S"]);
    expect(container.textContent).toContain("14 projects · 20W to 24S");
  });

  it("draws a motif per role family and colors tiles in wall order", () => {
    mount(valid(5));
    const motif = (i: number) => tiles()[i].innerHTML;
    expect(motif(0)).toContain("rounded-full");
    expect(motif(3)).toContain("rounded-tr-full");
    expect(motif(4)).toContain("rounded-t-full");
    const bg = (i: number) => (tiles()[i].firstElementChild as HTMLElement).style.backgroundColor;
    expect(new Set([bg(0), bg(1), bg(2)]).size).toBe(3);
  });

  it("names the term, projects and role on each tile", () => {
    mount(valid(2));
    expect(tiles()[1].getAttribute("aria-label")).toBe("20S · Project 1 · Design");
  });
});

describe("expired or used link", () => {
  it("keeps the layout, drops the strip and button and offers a fresh link", async () => {
    mount({ status: "unavailable" });
    expect(container.querySelector("h1")?.textContent).toBe("This link has expired or was already used.");
    expect(container.querySelector("aside")?.textContent).toContain("dali.os");
    expect(container.querySelector("aside img")?.getAttribute("src")).toBe(INVITE_PHOTO.src);
    expect(container.textContent).not.toContain("Your time at DALI");
    expect(container.textContent).not.toContain("Continue as");
    await act(async () => {
      button("Email me a new link").click();
    });
    expect(posts).toEqual([{ intent: "new-link" }]);
  });

  it("offers the solid button and a way to sign in instead", () => {
    mount({ status: "unavailable" });
    expect(button("Email me a new link")!.className).toContain("dali-btn--solid");
    const signIn = [...container.querySelectorAll("a")].find((a) => a.textContent === "Sign in");
    expect(signIn?.getAttribute("href")).toBe("/login");
  });

  it("confirms once a fresh link is on its way", () => {
    mount({ status: "unavailable" }, true);
    expect(container.textContent).toContain("a new one is on its way");
    expect(button("Email me a new link")).toBeUndefined();
  });
});

describe("signed in as someone else", () => {
  it("says who this browser is signed in as and offers to switch or stay", () => {
    mount(valid(2, { signedInAs: "Grace Hopper" }));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "This browser is signed in as Grace Hopper. This invite is for Jai.",
    );
    expect(button("Sign out and continue as Jai")).toBeTruthy();
    expect(button("Continue as Jai")).toBeUndefined();
    const stay = [...container.querySelectorAll("a")].find((a) => a.textContent === "Stay as Grace Hopper");
    expect(stay?.getAttribute("href")).toBe("/");
  });

  it("shows no notice to someone who is not signed in", () => {
    mount(valid(2));
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
