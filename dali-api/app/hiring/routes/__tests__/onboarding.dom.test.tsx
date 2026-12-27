// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoutesStub, Link } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import HiringOnboarding from "../onboarding";

const row = {
  userId: "u1",
  name: "Ada Lovelace",
  photoUrl: null,
  domainKey: "design",
  role: "Designer",
  cycleId: "c1",
  cycleName: "Fall",
  startTermId: null,
  startTermCode: null,
  ownStartTermId: null,
  cycleTermSortKey: null,
  daliEmail: null,
  emailCreated: false,
  inSlack: false,
  figmaInvited: false,
  profileSubmitted: false,
};

describe("reminding members", () => {
  const remind = async (answer: () => unknown) => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const terms = [
      { id: "t1", code: "26F", sortKey: 1 },
      { id: "t2", code: "27W", sortKey: 2 },
    ];
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => createElement("div", null, createElement(Link, { to: "/?term=t2" }), createElement(HiringOnboarding)),
        action: answer,
        loader: ({ request }) => ({
          cycles: [{ id: "c1", name: "Fall" }],
          selectedCycleId: "c1",
          domains: [],
          selectedDomain: null,
          rows: [row],
          allCycles: false,
          pillRoles: [],
          terms,
          startTermCandidates: [],
          hasUntermed: false,
          selectedTermId: new URL(request.url).searchParams.get("term") ?? "t1",
          profileForm: null,
          selectableForms: [],
          currentTermId: null,
        }),
      },
    ]);
    const { container } = renderDom(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] }))),
    );
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    await settle();
    const bell = () => container.querySelector<HTMLElement>('th [aria-label^="Remind "], th [aria-label^="Sent to"]')!;
    await act(async () => bell().click());
    await settle();
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.includes("DALI OS"))!.click());
    await settle();
    await act(async () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Send")!.click());
    await settle();
    return { container, bell, settle };
  };

  it("says why a reminder didn't go out", async () => {
    await remind(() => Response.json({ error: "Nobody left to remind." }, { status: 400 }));
    expect(document.body.textContent).toContain("Nobody left to remind.");
    vi.unstubAllGlobals();
  });

  it("offers the reminder again for another start term", async () => {
    const { container, bell, settle } = await remind(() => ({ ok: true, count: 1 }));
    expect(bell().getAttribute("aria-label")).toContain("Sent to 1");
    await act(async () => container.querySelector<HTMLElement>('a[href="/?term=t2"]')!.click());
    await settle();
    expect(bell().getAttribute("aria-label")).toContain("Remind 1");
    vi.unstubAllGlobals();
  });
});

describe("HiringOnboarding", () => {
  it("renders each member name as a link to their profile", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: HiringOnboarding,
        loader: () => ({
          cycles: [{ id: "c1", name: "Fall" }],
          selectedCycleId: "c1",
          domains: [],
          selectedDomain: null,
          rows: [row],
          allCycles: false,
          pillRoles: [],
          terms: [],
          startTermCandidates: [],
          hasUntermed: false,
          selectedTermId: null,
          profileForm: null,
          selectableForms: [],
          currentTermId: null,
        }),
      },
    ]);
    const { container } = renderDom(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] }))),
    );
    await act(async () => {});
    const link = container.querySelector<HTMLAnchorElement>('a[href="/members/u1"]');
    expect(link?.textContent).toBe("Ada Lovelace");
    vi.unstubAllGlobals();
  });
});
