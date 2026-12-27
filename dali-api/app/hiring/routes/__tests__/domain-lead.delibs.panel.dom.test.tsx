// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider, SidePanelSlotVisibility } from "~/components/side-panel/slot";
import { NAMES, loads, useFetcherMock } from "~/hiring/components/delibs/__tests__/applicant-fixtures";

vi.mock("react-router", async () => ({
  ...(await vi.importActual<typeof import("react-router")>("react-router")),
  useFetcher: () => useFetcherMock(),
}));
vi.mock("~/lib/db.server");
vi.stubGlobal("fetch", vi.fn());
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/hiring/lib/cycle-access.server", () => ({ canManageCycle: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", () => ({ requirePageSignedOrRedirect: vi.fn() }));
vi.mock("~/hiring/lib/cycle-stages.server", () => ({ delibsQualifier: vi.fn() }));
vi.mock("~/hiring/lib/anonymization.server", () => ({ domainApplicationBlindLabels: vi.fn(), blindUser: vi.fn() }));
vi.mock("~/hiring/lib/email-engagement.server", () => ({ getEngagementSummaries: vi.fn() }));
vi.mock("~/hooks/useEventStream", () => ({ useEventStream: vi.fn() }));
vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEngagementChip: () => null }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/board/KanbanBoard", () => ({
  KanbanBoard: ({ columns, renderCard, onDragEnd }: { columns: any[]; renderCard: (card: any, o: any) => ReactNode; onDragEnd: (e: any) => void }) => (
    <div>
      <button type="button" data-drop onClick={() => onDragEnd({ active: { id: "da1" }, over: { id: "Advance" } })} />
      {columns.map((c) => (
        <section key={c.id} data-column={c.id}>
          {c.cards.map((card: any) => (
            <div key={card.id}>{renderCard(card, { isDragging: false, dragHandleProps: {} })}</div>
          ))}
        </section>
      ))}
    </div>
  ),
}));

import DelibsKanban from "../domain-lead.delibs.$id";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const columns = ["No Decision", "Advance", "Reject"];
const domainApplications = Object.entries(NAMES).map(([id, [firstName, lastName]]) => ({
  id,
  application: { userId: `u-${id}`, user: { firstName, lastName } },
  reviews: [],
  interviews: [],
  decisions: [],
  emailEngagement: null,
}));
const loaderData = {
  session: {
    id: "s1",
    status: "Active",
    applicationCycleId: "c1",
    domain: { name: "Engineering" },
    columnOrder: { "No Decision": ["da1", "da2"], Reject: ["da4"], Advance: ["da3"] },
  },
  domainApplications,
  collabToken: "tok",
  userName: "Lead",
  round: { index: 0, label: "Round 1", columns, advanceColumn: "Advance" },
  columns,
};

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(url = "/") {
  router = createMemoryRouter(
    [
      {
        path: "/",
        loader: ({ request }) =>
          new URL(request.url).searchParams.has("other")
            ? { ...loaderData, session: { ...loaderData.session, id: "s2", columnOrder: { Advance: ["da1", "da2", "da3", "da4"] } } }
            : loaderData,
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <SidePanelSlotVisibility hidden={false}>
                  <DelibsKanban />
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
  [...document.querySelectorAll<HTMLElement>("[role=button]")].find((b) => b.textContent?.includes(name))!;
const side = () => new URLSearchParams(router.state.location.search).get("side");
const panel = () => document.querySelector("aside[data-side-panel=applicant]");
const step = async (label: "Next" | "Previous") => {
  await act(async () => document.querySelector<HTMLElement>(`[aria-label='${label}']`)!.click());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250));
  });
};

beforeEach(() => {
  loads.length = 0;
});
afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  document.body.innerHTML = "";
});

describe("domain lead delibs header", () => {
  it("says a round is closed beside its title, with no Close button", async () => {
    loaderData.session.status = "Closed";
    await mount();
    loaderData.session.status = "Active";
    expect(container.querySelector("h1")!.parentElement!.textContent).toBe("Round 1 · EngineeringClosed");
    expect(container.textContent).not.toContain("Close delibs");
  });
});

describe("moving a card and closing delibs", () => {
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  const column = (id: string) => container.querySelector(`[data-column="${id}"]`)!.textContent;
  const drop = async () => {
    await act(async () => container.querySelector<HTMLElement>("[data-drop]")!.click());
    await settle();
  };
  const press = async (label: string, root: ParentNode = document) => {
    await act(async () => [...root.querySelectorAll<HTMLElement>("button")].filter((b) => b.textContent === label).at(-1)!.click());
    await settle();
  };

  it.each([
    ["is refused", () => Promise.resolve(Response.json({ error: "These delibs are closed." }, { status: 409 })), "These delibs are closed."],
    ["can't reach the server", () => Promise.reject(new TypeError("Failed to fetch")), "Couldn't reach the server."],
  ])("puts the card back and says why when a move %s", async (_name, answer, message) => {
    vi.mocked(fetch).mockImplementation(answer);
    await mount();
    await drop();
    expect(column("No Decision")).toContain("Ada Lovelace");
    expect(column("Advance")).not.toContain("Ada Lovelace");
    expect(document.body.textContent).toContain(message);
    expect(container.textContent).not.toContain("Saving");
  });

  it("keeps the card where the server saved it", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ columnOrder: { "No Decision": ["da2"], Advance: ["da3", "da1"], Reject: ["da4"] } }));
    await mount();
    await drop();
    expect(column("Advance")).toContain("Ada Lovelace");
  });

  it("stays on the board and says why when closing is refused", async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(Response.json({ error: "Someone moved a card." }, { status: 409 })));
    await mount();
    await press("Close delibs");
    await press("Close", document.querySelector("[role=dialog], [role=alertdialog]")!);
    expect(document.body.textContent).toContain("Someone moved a card.");
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows another board's own columns when you go straight to it", async () => {
    await mount();
    await act(async () => router.navigate("/?other=1"));
    await settle();
    expect(column("Advance")).toContain("Ada Lovelace");
    expect(column("No Decision")).toBe("");
  });
});

describe("domain lead delibs board applicant panel", () => {
  it("lets a narrow card's badges wrap, so the average score stays in it", async () => {
    const [first] = domainApplications as { reviews: unknown[] }[];
    first.reviews = [{ id: "r1", submittedAt: null, isActive: true, reviewer: { firstName: "Mira", lastName: "Chen" } }];
    await mount();
    first.reviews = [];
    const pill = [...card("Ada Lovelace").querySelectorAll("span")].find((s) => s.textContent === "1 of 1 review missing")!;
    expect([...pill.classList]).toEqual(expect.arrayContaining(["max-w-full", "whitespace-normal!"]));
    expect(pill.parentElement!.classList).toContain("flex-wrap");
  });

  it("opens a side panel from a card, not a modal", async () => {
    await mount();
    await act(async () => card("Alan Turing").click());
    await act(async () => {});
    expect(side()).toBe("applicant:da3");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(panel()!.textContent).toContain("Alan Turing");
    expect(loads).toEqual(["/api/hiring/domain-applications/da3/full-context"]);
  });

  it("steps through the columns in the order they are displayed", async () => {
    await mount("/?side=applicant:da2");
    expect(panel()!.textContent).toContain("2 of 4");
    await step("Next");
    expect(side()).toBe("applicant:da3");
    await step("Next");
    expect(side()).toBe("applicant:da4");
    expect(document.querySelector<HTMLButtonElement>("[aria-label='Next']")!.disabled).toBe(true);
  });
});
