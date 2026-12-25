// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { APPLICATION_TABS } from "~/partners/lib/record-tab";

vi.mock("../application/PropertyRail", () => ({ PropertyRail: () => null }));
vi.mock("../application/StageActions", () => ({ StageActions: () => null }));
vi.mock("../application/ActivityTab", () => ({ ActivityTab: () => createElement("p", null, "Activity feed") }));
vi.mock("../application/DetailsTab", () => ({ DetailsTab: () => createElement("p", null, "Details body") }));

import { PartnerApplicationModal } from "../PartnerApplicationModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const detail = {
  application: {
    id: "a1",
    title: "Immersive Admissions Tour",
    iconEmoji: null,
    stage: "Deciding",
    resultingProjectId: null,
    applicant: { id: "c1", name: "Kathryn Bezella" },
    partner: null,
    domains: [],
  },
  activities: [],
  actorNames: {},
  emailThreads: [],
};

const Providers = ({ children }: { children?: React.ReactNode }) =>
  createElement(ToastProvider, null, createElement(DialogProvider, null, children));

async function openMenu() {
  await act(async () =>
    document.body.querySelector<HTMLButtonElement>("button[aria-label='Actions for Immersive Admissions Tour']")!.click(),
  );
}
const menuLabels = () => Array.from(document.body.querySelectorAll("[role=menuitem]")).map((e) => e.textContent?.trim());
async function pick(label: string) {
  await act(async () => {
    Array.from(document.body.querySelectorAll<HTMLElement>("[role=menuitem]")).find((e) => e.textContent?.trim() === label)!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

let container: HTMLDivElement;
let root: Root;

async function mount(props: { planningTab?: React.ReactNode; projectId?: string | null; canEdit?: boolean }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          Providers,
          null,
          createElement(PartnerApplicationModal, {
            card: { id: "a1" },
            canEdit: true,
            domainOptions: [],
            termOptions: [],
            onClose: () => {},
            onChanged: () => {},
            ...props,
          }),
        ),
      ),
    ),
  );
  await act(async () => {});
}

const tabLabels = () =>
  Array.from(document.body.querySelectorAll("[aria-label='Application sections'] button")).map((b) => b.textContent?.trim());

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(detail), { headers: { "content-type": "application/json" } })),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("PartnerApplicationModal opened from Planning", () => {
  it("leads with a Planning tab showing the planning content, ahead of the application's own tabs", async () => {
    await mount({ planningTab: createElement("p", null, "Planning body") });
    expect(tabLabels()[0]).toBe("Planning");
    expect(tabLabels()).toContain("Details");
    expect(document.body.textContent).toContain("Planning body");
    expect(document.body.textContent).not.toContain("Activity feed");
  });

  it("switches from the Planning tab to the application's details", async () => {
    await mount({ planningTab: createElement("p", null, "Planning body") });
    await act(async () =>
      Array.from(document.body.querySelectorAll<HTMLButtonElement>("[aria-label='Application sections'] button"))
        .find((b) => b.textContent?.trim() === "Details")!
        .click(),
    );
    expect(document.body.textContent).toContain("Details body");
    expect(document.body.textContent).not.toContain("Planning body");
  });

  it("links to the project page from the menu when the application belongs to a project", async () => {
    await mount({ planningTab: createElement("p", null, "Planning body"), projectId: "p9" });
    await openMenu();
    expect(menuLabels()).toEqual(["Open project", "Copy link", "Rename", "Delete application"]);
    expect(document.body.querySelector("a[role=menuitem]")?.getAttribute("href")).toBe("/projects/p9");
  });
});

describe("PartnerApplicationModal opened from the board", () => {
  it("has the full page's tabs in the same order and opens on Overview", async () => {
    await mount({});
    expect(tabLabels()).toEqual(APPLICATION_TABS.map((t) => t.label));
    expect(document.body.textContent).toContain("Activity feed");
  });

  it("keeps rename and delete in its menu, and leaves out the project when there is none", async () => {
    await mount({});
    expect(document.body.querySelector("[aria-label='Edit title']")).toBeNull();
    await openMenu();
    expect(menuLabels()).toEqual(["Copy link", "Rename", "Delete application"]);
  });

  it("copies the link to the full page", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await mount({});
    await openMenu();
    await pick("Copy link");
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/core/partners/applications/a1`);
  });

  it("opens the title for editing from Rename", async () => {
    await mount({});
    await openMenu();
    await pick("Rename");
    expect(document.body.querySelector<HTMLInputElement>("input[aria-label='Application title']")?.value).toBe(
      "Immersive Admissions Tour",
    );
  });

  it("offers only the link to someone who can't edit", async () => {
    await mount({ canEdit: false });
    await openMenu();
    expect(menuLabels()).toEqual(["Copy link"]);
  });
});
