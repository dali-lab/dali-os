// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider, SidePanelSlotVisibility } from "~/components/side-panel/slot";
import { NAMES, loads, useFetcherMock } from "~/hiring/components/delibs/__tests__/applicant-fixtures";
import { DelibsView } from "../DelibsView";

vi.mock("react-router", async () => ({
  ...(await vi.importActual<typeof import("react-router")>("react-router")),
  useFetcher: () => useFetcherMock(),
}));
vi.mock("~/hooks/useEventStream", () => ({ useEventStream: vi.fn() }));
vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEngagementChip: () => null }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sessions = [
  {
    id: "s1",
    applicationCycleId: "c1",
    domain: { name: "Engineering" },
    roundLabel: "Round 1",
    cycleName: "Fall",
    columns: ["No Decision", "Advance"],
    columnOrder: { "No Decision": ["da1"], Advance: ["da2"] },
  },
  {
    id: "s2",
    applicationCycleId: "c1",
    domain: { name: "Design" },
    roundLabel: "Round 1",
    cycleName: "Fall",
    columns: ["No Decision"],
    columnOrder: { "No Decision": ["da3", "da4"] },
  },
];
const applications = Object.entries(NAMES).map(([id, [firstName, lastName]]) => ({
  id,
  application: { userId: `u-${id}`, user: { firstName, lastName } },
}));

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(url = "/") {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <SidePanelSlotVisibility hidden={false}>
                  <DelibsView delibsSessions={sessions} delibsApplications={applications} showCycle={false} emailEngagement={{}} />
                </SidePanelSlotVisibility>
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  await act(async () => {});
}

const card = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes(name))!;
const side = () => new URLSearchParams(router.state.location.search).get("side");
const panel = () => document.querySelector("aside[data-side-panel=applicant]");

beforeEach(() => {
  loads.length = 0;
});
afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  document.body.innerHTML = "";
});

describe("DelibsView applicant panel", () => {
  it("opens a side panel from a card, not a modal", async () => {
    await mount();
    expect(panel()).toBeNull();
    await act(async () => card("Grace Hopper").click());
    await act(async () => {});
    expect(side()).toBe("applicant:da2");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(panel()!.textContent).toContain("Grace Hopper");
    expect(loads).toEqual(["/api/hiring/domain-applications/da2/full-context"]);
  });

  it("steps within the session the applicant belongs to", async () => {
    await mount("/?side=applicant:da3");
    expect(panel()!.textContent).toContain("1 of 2");
    await act(async () => document.querySelector<HTMLElement>("[aria-label='Next']")!.click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(side()).toBe("applicant:da4");
  });

  it("reopens the panel from the url on load", async () => {
    await mount("/?side=applicant:da1");
    expect(panel()!.textContent).toContain("Ada Lovelace");
    expect(panel()!.textContent).toContain("1 of 2");
  });
});

it("puts each session one heading below the page, and its columns one below that", async () => {
  await mount();
  const levels = [...container.querySelectorAll("h1, h2, h3, h4")].map((h) => h.tagName);
  expect(levels).toEqual(["H2", "H3", "H3", "H2", "H3"]);
});
