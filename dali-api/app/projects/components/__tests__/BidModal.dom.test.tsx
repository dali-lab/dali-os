// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter, useSearchParams } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { MemberCardModel } from "../../lib/staffing-board";
import { BidModal, bidAfterPlace, bidOrder } from "../BidModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const card = (userId: string, columnKey: string) => ({ userId, columnKey }) as MemberCardModel;
const pref = (projectId: string, preferenceRank: number) => ({
  projectId,
  domainId: "dom",
  level: "P1" as const,
  preferenceRank,
  notes: null,
});
const member = (userId: string, firstName: string) => ({
  userId,
  firstName,
  lastName: "Test",
  preferences: [pref("p1", 1)],
  bidFields: [] as { label: string; value: string }[],
});
const WHY = "What excites you most about this project?";
const MEMBERS: Record<string, ReturnType<typeof member> & { domainLevels?: { domainId: string; domainName: string; level: "P1" | "P2" | "P3" }[] }> = {
  ...Object.fromEntries(["a", "b", "c", "d"].map((u) => [u, member(u, u.toUpperCase())])),
  e: {
    ...member("e", "Ada"),
    preferences: [pref("p1", 1), pref("p2", 2)],
    domainLevels: [{ domainId: "pm", domainName: "Product Management", level: "P1" }],
    bidFields: [
      { label: "What do you want to learn this term?", value: "Technical skills" },
      { label: "Project Pref #1", value: "Alpha" },
      { label: WHY, value: "Alpha essay" },
      { label: "Project Pref #2", value: "Beta" },
      { label: WHY, value: "Beta essay" },
      { label: "Anything else?", value: "School-specific missions" },
    ],
  },
  n: { ...member("n", "Nadia"), preferences: [] },
};
const known = (u: string) => u in MEMBERS;

describe("bidOrder", () => {
  it("lists members column by column, once each, skipping unknown cards", () => {
    const cards = [card("a", "u"), card("b", "u"), card("x", "u"), card("c", "p1"), card("a", "p1")];
    expect(bidOrder(cards, known)).toEqual(["a", "b", "c"]);
  });
});

describe("bidAfterPlace", () => {
  const cards = [card("a", "u"), card("b", "u"), card("c", "u"), card("d", "p1")];
  it("picks the card that followed in the same column", () => {
    expect(bidAfterPlace(cards, "a", known)).toBe("b");
    expect(bidAfterPlace(cards, "b", known)).toBe("c");
  });
  it("falls back to the previous card when the placed one was last", () => {
    expect(bidAfterPlace(cards, "c", known)).toBe("b");
  });
  it("returns null when the column has no one else", () => {
    expect(bidAfterPlace(cards, "d", known)).toBeNull();
    expect(bidAfterPlace(cards, "zz", known)).toBeNull();
  });
});

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;
const onPlace = vi.fn();

function Page({ cards, canManage }: { cards: MemberCardModel[]; canManage: boolean }) {
  const [, setParams] = useSearchParams();
  return (
    <>
      <button type="button" data-open onClick={() => setParams({ side: "bid:a" })}>
        open a
      </button>
      <BidModal
        cards={cards}
        getMember={(u) => MEMBERS[u]}
        projectNames={{ p1: "Alpha", p2: "Beta", p3: "Gamma" }}
        boardProjects={[
          { id: "p1", name: "Alpha" },
          { id: "p2", name: "Beta" },
          { id: "p3", name: "Gamma" },
        ]}
        assignedProjectIds={(u) => (u === "c" ? ["p3"] : [])}
        staffedCounts={{ p3: 4 }}
        canManage={canManage}
        onPlace={onPlace}
      />
    </>
  );
}

async function mount(cards: MemberCardModel[], url = "/?side=bid:a", canManage = true) {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <Page cards={cards} canManage={canManage} />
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

const click = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const panel = () => document.querySelector("[role=dialog]");
const side = () => new URLSearchParams(router.state.location.search).get("side");
const place = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Place here") ?? null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  onPlace.mockClear();
});

const COLUMN = [card("a", "u"), card("b", "u"), card("c", "u"), card("d", "p1")];

describe("BidModal", () => {
  it("opens as a popup from the url with the name and position", async () => {
    await mount(COLUMN);
    expect(panel()?.getAttribute("aria-modal")).toBe("true");
    expect(document.querySelector("aside[data-side-panel]")).toBeNull();
    expect(panel()?.textContent).toContain("A Test");
    expect(panel()?.textContent).toContain("1 of 4");
  });

  it("shows the member's name once visibly, in the body, and still names the dialog", async () => {
    await mount(COLUMN);
    const title = panel()?.querySelector("#bid-modal-title");
    expect(title?.textContent).toBe("A Test");
    expect(title?.querySelector(".sr-only")).not.toBeNull();
    expect(panel()?.getAttribute("aria-labelledby")).toBe("bid-modal-title");
    const visible = [...panel()!.querySelectorAll("p, h1, h2, h3")].filter(
      (el) => el.textContent === "A Test" && !el.closest(".sr-only") && !el.querySelector(".sr-only"),
    );
    expect(visible).toHaveLength(1);
    expect(visible[0].closest("#bid-modal-title")).toBeNull();
  });

  it("renders nothing for a member that is not on the board", async () => {
    await mount(COLUMN, "/?side=bid:zz");
    expect(panel()).toBeNull();
  });

  it("steps through the board order and disables the ends", async () => {
    await mount(COLUMN);
    const prev = () => document.querySelector<HTMLButtonElement>("[aria-label='Previous']")!;
    const next = () => document.querySelector<HTMLButtonElement>("[aria-label='Next']")!;
    expect(prev().disabled).toBe(true);
    await click(next());
    expect(side()).toBe("bid:b");
    await click(next());
    await click(next());
    expect(side()).toBe("bid:d");
    expect(next().disabled).toBe(true);
    await click(prev());
    expect(side()).toBe("bid:c");
  });

  it("places the member and opens the next bid in the same column", async () => {
    await mount(COLUMN);
    await click(place());
    expect(onPlace).toHaveBeenCalledWith("a", "p1");
    expect(side()).toBe("bid:b");
    expect(panel()).not.toBeNull();
  });

  it("closes after placing the only member in the column", async () => {
    await mount([card("a", "u"), card("d", "p1")], "/?side=bid:d");
    await click(place());
    expect(onPlace).toHaveBeenCalledWith("d", "p1");
    expect(panel()).toBeNull();
    expect(side()).toBeNull();
  });

  it("offers no placement to viewers", async () => {
    await mount(COLUMN, "/?side=bid:a", false);
    expect(place()).toBeNull();
  });

  it("shows who the member is", async () => {
    await mount([card("e", "u")], "/?side=bid:e");
    expect(panel()?.textContent).toContain("Unassigned");
    expect(panel()?.querySelector("[aria-label=Domains]")?.textContent).toBe("Product Management P1");
  });

  it("names the projects a placed member is on", async () => {
    await mount([card("c", "p3")], "/?side=bid:c");
    expect(panel()?.textContent).toContain("On Gamma");
  });

  it("puts the first choice first with the only primary place button", async () => {
    await mount([card("e", "u")], "/?side=bid:e");
    const rows = [...panel()!.querySelectorAll("ol > li")].map((li) => li.textContent);
    expect(rows).toEqual(["1AlphaPlace here", "2BetaPlace here"]);
    const buttons = [...panel()!.querySelectorAll("ol button")];
    expect(buttons[0].className).toContain("dali-btn--primary");
    expect(buttons[1].className).toContain("dali-btn--secondary");
  });

  it("places on an unranked project from the picker, with its staffed count", async () => {
    await mount([card("e", "u")], "/?side=bid:e");
    const input = document.querySelector<HTMLInputElement>("input[aria-label='Place on another project']")!;
    await act(async () => input.focus());
    const options = [...document.querySelectorAll("[role=option]")];
    expect(options.map((o) => o.textContent)).toEqual(["Gamma4 staffed"]);
    await click(options[0]);
    expect(onPlace).toHaveBeenCalledWith("e", "p3");
  });

  it("files answers under each project, first one open and the rest collapsed", async () => {
    await mount([card("e", "u")], "/?side=bid:e");
    const text = panel()!.textContent!;
    expect(text).toContain("About this bid");
    expect(text).toContain("Technical skills");
    expect(text).toContain("School-specific missions");
    expect(text).not.toContain("Project Pref #1");
    expect(text).toContain("Alpha essay");
    expect(text).not.toContain("Beta essay");
    const toggles = [...panel()!.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
    expect(toggles.map((t) => t.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
    expect(toggles[1].textContent).toContain("1 answer");
    await click(toggles[1]);
    expect(panel()!.textContent).toContain("Beta essay");
  });

  it("says when the member did not bid", async () => {
    await mount([card("n", "u")], "/?side=bid:n");
    expect(panel()?.textContent).toContain("No bid this cycle. Place them on a project below.");
    expect(panel()?.querySelector("ol")).toBeNull();
  });

  it("offers no picker to viewers", async () => {
    await mount([card("e", "u")], "/?side=bid:e", false);
    expect(document.querySelector("input[aria-label='Place on another project']")).toBeNull();
    expect(panel()?.textContent).toContain("Alpha essay");
  });
});
