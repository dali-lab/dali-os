// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { CurriculumJourneyPanel } from "../CurriculumJourneyPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const journeys = [
  { id: "j-fab", title: "Digital Fab", domainName: "Engineering" },
  { id: "j-web", title: "Web Basics", domainName: "Engineering" },
  { id: "j-ux", title: "UX Research", domainName: "Design" },
];

let container: HTMLDivElement;
let root: Root;
let posted: Record<string, string>[] = [];

async function mount(pairable = journeys) {
  posted = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <CurriculumJourneyPanel journey={null} pairableJourneys={pairable} />,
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

const search = () => document.body.querySelector<HTMLInputElement>('input[aria-label="Journey to pair"]')!;
const domainTrigger = () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Domain"]')!;
const options = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="option"]'));
const optionLabels = () => options().map((o) => o.querySelector("span span")?.textContent ?? o.textContent);
const pairButton = () =>
  Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "Pair journey")!;
const journeyId = () => document.body.querySelector<HTMLInputElement>('input[type="hidden"][name="journeyId"]')!.value;

async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const openSearch = () => act(async () => search().click());
const pickOption = (label: string) =>
  act(async () => options().find((o) => o.textContent?.includes(label))!.click());
async function pickDomain(label: string) {
  await act(async () => domainTrigger().click());
  await pickOption(label);
}

describe("CurriculumJourneyPanel journey picker", () => {
  it("lists every journey by title with its domain, and can't pair until one is picked", async () => {
    await mount();
    expect(pairButton().disabled).toBe(true);
    await openSearch();
    expect(optionLabels()).toEqual(["Digital Fab", "UX Research", "Web Basics"]);
    expect(options()[1]!.textContent).toContain("Design");
  });

  it("offers each domain with how many journeys it has", async () => {
    await mount();
    await act(async () => domainTrigger().click());
    const labels = options().map((o) => o.textContent);
    expect(labels).toEqual(["All domains3", "Design1", "Engineering2"]);
  });

  it("narrows the journeys to the chosen domain", async () => {
    await mount();
    await pickDomain("Engineering");
    await openSearch();
    expect(optionLabels()).toEqual(["Digital Fab", "Web Basics"]);
  });

  it("finds journeys by typing part of a title or a domain", async () => {
    await mount();
    await openSearch();
    await type(search(), "fab");
    expect(optionLabels()).toEqual(["Digital Fab"]);
    await type(search(), "design");
    expect(optionLabels()).toEqual(["UX Research"]);
    await type(search(), "zzz");
    expect(document.body.textContent).toContain("No journeys match");
  });

  it("pairs the picked journey", async () => {
    await mount();
    await openSearch();
    await pickOption("Web Basics");
    expect(journeyId()).toBe("j-web");
    expect(pairButton().disabled).toBe(false);
    await act(async () => pairButton().click());
    expect(posted).toEqual([{ intent: "pair-journey", journeyId: "j-web" }]);
  });

  it("clears a picked journey that isn't in the newly chosen domain, and keeps one that is", async () => {
    await mount();
    await openSearch();
    await pickOption("Web Basics");
    await pickDomain("Engineering");
    expect(journeyId()).toBe("j-web");
    await pickDomain("Design");
    expect(journeyId()).toBe("");
    expect(pairButton().disabled).toBe(true);
  });

  it("says to create a journey first when none are free to pair", async () => {
    await mount([]);
    expect(document.body.textContent).toContain("No unpaired journeys yet. Create one in Journeys first.");
    expect(search()).toBeNull();
  });
});
