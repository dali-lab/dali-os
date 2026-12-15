// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter, useSearchParams } from "react-router";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { MemberCardModel } from "../../lib/staffing-board";
import { BidSidePanel, bidAfterPlace, bidOrder } from "../BidSidePanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const card = (userId: string, columnKey: string) => ({ userId, columnKey }) as MemberCardModel;
const member = (userId: string, firstName: string) => ({
  userId,
  firstName,
  lastName: "Test",
  preferences: [],
  bidFields: [],
});
const MEMBERS = Object.fromEntries(["a", "b", "c", "d"].map((u) => [u, member(u, u.toUpperCase())]));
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
      <BidSidePanel
        cards={cards}
        getMember={(u) => MEMBERS[u]}
        projectNames={{ p1: "Alpha" }}
        boardProjects={[{ id: "p1", name: "Alpha" }]}
        assignedProjectIds={() => []}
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
              <SidePanelSlotProvider>
                <Page cards={cards} canManage={canManage} />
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

const click = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const panel = () => document.querySelector("aside[data-side-panel=bid]");
const side = () => new URLSearchParams(router.state.location.search).get("side");
const place = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Place here") ?? null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  onPlace.mockClear();
});

const COLUMN = [card("a", "u"), card("b", "u"), card("c", "u"), card("d", "p1")];

describe("BidSidePanel", () => {
  it("opens from the url with crumbs and position", async () => {
    await mount(COLUMN);
    expect(panel()?.textContent).toContain("Bids");
    expect(panel()?.textContent).toContain("A Test");
    expect(panel()?.textContent).toContain("1 of 4");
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
});
