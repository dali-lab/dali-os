// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import type { OfferingJourney, PairableJourney } from "~/education/lib/journey-link.server";
import { CurriculumJourneyPanel, JOURNEYS_PER_PAGE } from "../CurriculumJourneyPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const journey = (id: string, title: string, domainName: string, publishedAt: string | null, moduleCount = 3): PairableJourney => ({
  id,
  title,
  domainName,
  moduleCount,
  publishedAt,
});

const journeys = [
  journey("j-fab", "Digital Fab", "Engineering", "2026-11-20T15:00:00Z", 6),
  journey("j-ux", "UX Research", "Design", "2026-10-02T15:00:00Z", 1),
  journey("j-web", "Web Basics", "Engineering", null, 4),
];

let container: HTMLDivElement;
let root: Root;
let posted: Record<string, string>[] = [];

async function mount(pairable = journeys, paired: OfferingJourney | null = null) {
  posted = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <CurriculumJourneyPanel journey={paired} pairableJourneys={pairable} />,
      action: async ({ request }) => {
        posted.push(Object.fromEntries((await request.formData()).entries()) as Record<string, string>);
        return null;
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] }))),
    ),
  );
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const search = () => document.body.querySelector<HTMLInputElement>('input[aria-label="Search journeys"]')!;
const domainTrigger = () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Domain"]')!;
const rows = () => Array.from(document.body.querySelectorAll("li")).filter((li) => li.querySelector('button[aria-label^="Use "]'));
const titles = () => rows().map((li) => li.querySelector("p")?.textContent);
const button = (label: string) => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const text = () => document.body.textContent ?? "";

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function pickDomain(label: string) {
  await act(async () => domainTrigger().click());
  const option = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="option"]')).find(
    (o) => o.textContent === label,
  )!;
  await act(async () => option.click());
}
const click = (el: HTMLElement) => act(async () => el.click());

describe("CurriculumJourneyPanel journey picker", () => {
  it("lists journeys in the order given, newest published first, with domain, modules and status", async () => {
    await mount();
    expect(titles()).toEqual(["Digital Fab", "UX Research", "Web Basics"]);
    expect(rows()[0]!.textContent).toContain("Engineering, 6 modules, published Nov 2026");
    expect(rows()[1]!.textContent).toContain("Design, 1 module, published Oct 2026");
    expect(rows()[2]!.textContent).toContain("Engineering, 4 modules, draft");
  });

  it("narrows to one domain", async () => {
    await mount();
    await pickDomain("Engineering");
    expect(titles()).toEqual(["Digital Fab", "Web Basics"]);
  });

  it("finds journeys by part of a title or a domain", async () => {
    await mount();
    await type(search(), "fab");
    expect(titles()).toEqual(["Digital Fab"]);
    await type(search(), "design");
    expect(titles()).toEqual(["UX Research"]);
    await type(search(), "zzz");
    expect(titles()).toEqual([]);
    expect(text()).toContain("No journeys match");
  });

  it("pairs the journey on the row clicked", async () => {
    await mount();
    await click(button("Use UX Research"));
    expect(posted).toEqual([{ intent: "pair-journey", journeyId: "j-ux" }]);
  });

  describe("paging", () => {
    const many = Array.from({ length: JOURNEYS_PER_PAGE * 2 + 1 }, (_, i) =>
      journey(`j${i}`, `Journey ${i + 1}`, i % 2 ? "Design" : "Engineering", "2026-11-01T15:00:00Z"),
    );

    it("shows one page at a time and moves forward and back", async () => {
      await mount(many);
      expect(titles()).toEqual(["Journey 1", "Journey 2", "Journey 3", "Journey 4"]);
      expect(text()).toContain("Page 1 of 3");
      expect(button("Previous").disabled).toBe(true);

      await click(button("Next"));
      expect(titles()![0]).toBe("Journey 5");
      await click(button("Next"));
      expect(titles()).toEqual(["Journey 9"]);
      expect(button("Next").disabled).toBe(true);

      await click(button("Previous"));
      expect(text()).toContain("Page 2 of 3");
    });

    it("goes back to the first page when the search or domain changes", async () => {
      await mount(many);
      await click(button("Next"));
      await type(search(), "Journey");
      expect(text()).toContain("Page 1 of 3");

      await click(button("Next"));
      await pickDomain("Design");
      expect(titles()![0]).toBe("Journey 2");
      expect(titles()).toHaveLength(JOURNEYS_PER_PAGE);
      expect(button("Next")).toBeNull();
    });

    it("hides the pager when everything fits on one page", async () => {
      await mount();
      expect(button("Next")).toBeNull();
    });
  });

  it("says what to do when there is no journey you can edit", async () => {
    await mount([]);
    expect(text()).toContain("No journey you can edit yet. Make one in Journeys");
    expect(search()).toBeNull();
  });
});

describe("CurriculumJourneyPanel with a journey", () => {
  const paired = {
    id: "j-ux",
    title: "UX Research",
    domainName: "Design",
    domainSlug: "design",
    isPublished: true,
    publicized: false,
    moduleCount: 1,
    modules: [],
  } as unknown as OfferingJourney;
  const labelled = (label: string) => Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label)!;
  const dialogButton = (label: string) =>
    Array.from(document.body.querySelector('[role="dialog"]')!.querySelectorAll("button")).find((b) => b.textContent?.trim() === label)!;

  it("changes it for another one, leaving the current one out of the list", async () => {
    await mount(journeys, paired);
    expect(titles()).toEqual([]);
    await click(labelled("Change"));
    expect(titles()).toEqual(["Digital Fab", "Web Basics"]);
    await click(button("Use Web Basics"));
    expect(posted).toEqual([{ intent: "pair-journey", journeyId: "j-web" }]);
  });

  it("has nothing to change to when it is the only one", async () => {
    await mount([journeys[1]!], paired);
    expect(labelled("Change").getAttribute("aria-disabled")).toBe("true");
  });

  it("asks before taking it off the course", async () => {
    await mount(journeys, paired);
    await click(labelled("Remove"));
    expect(posted).toEqual([]);
    await click(dialogButton("Remove"));
    await act(async () => {});
    expect(posted).toEqual([{ intent: "unpair-journey" }]);
  });

  it("lists it in Journeys only when the switch is pressed", async () => {
    await mount(journeys, paired);
    const toggle = document.body.querySelector<HTMLInputElement>('input[role="switch"]')!;
    expect(toggle.checked).toBe(false);
    await act(async () => void toggle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(posted).toEqual([]);
    await click(toggle);
    expect(posted).toEqual([{ intent: "set-journey-publicized", publicized: "1" }]);
  });
});
