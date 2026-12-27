// @vitest-environment jsdom
import { appliedFilters } from "~/components/__tests__/filter-bar-helpers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { RolesDomainsPage } from "../RolesDomainsPage";
import type { AccessDomain, AccessMember } from "~/core/lib/access";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const domain = (id: string, name: string): AccessDomain => ({ id, name, active: true, isSystem: false, usage: [] });
const member = (id: string, name: string, domainId: string): AccessMember => ({
  id,
  name,
  email: null,
  photoUrl: null,
  isLabMember: true,
  isAlum: false,
  access: "none",
  envAdmin: false,
  coreTitles: [],
  domains: [{ domainId, level: "P1", eligibilityId: null, leadAssignmentId: null }],
  otherLeads: [],
});

const data = {
  members: [member("u1", "Ada Lovelace", "d-web"), member("u2", "Grace Hopper", "d-ios")],
  domains: [domain("d-web", "Web"), domain("d-ios", "iOS")],
  term: "26F",
  viewerIsAdmin: false,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(SidePanelSlotProvider, null, createElement(RolesDomainsPage, { data })))),
    },
  ]);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub)));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const toggle = () => container.querySelector<HTMLButtonElement>("#domains-heading button")!;
const cards = () => container.querySelector<HTMLElement>("#domain-cards")!;
const card = (name: string) =>
  [...cards().querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes(name))!;

describe("RolesDomainsPage domain cards", () => {
  it("start collapsed", () => {
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().getAttribute("aria-controls")).toBe("domain-cards");
    expect(cards().hidden).toBe(true);
  });

  it("expand and collapse from the heading", async () => {
    await act(async () => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(cards().hidden).toBe(false);
    await act(async () => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(cards().hidden).toBe(true);
  });

  it("keep the picked domain's filter when collapsed", async () => {
    await act(async () => toggle().click());
    await act(async () => card("iOS").click());
    await act(async () => toggle().click());
    expect(appliedFilters()).toEqual({ Domain: "iOS" });
    expect(container.textContent).toContain("Grace Hopper");
    expect(container.textContent).not.toContain("Ada Lovelace");
  });
});

describe("RolesDomainsPage member rows", () => {
  it("puts each member's name in a button that opens their access in the side panel, with the next person one step away", async () => {
    const names = [...container.querySelectorAll<HTMLButtonElement>("tbody tr td:first-child button")].map(
      (b) => b.textContent,
    );
    expect(names).toEqual(["Ada Lovelace", "Grace Hopper"]);
    await act(async () =>
      [...container.querySelectorAll<HTMLButtonElement>("tbody button")].find((b) => b.textContent === "Ada Lovelace")!.click(),
    );
    const panel = document.querySelector('[data-side-panel="member"]');
    expect(panel?.getAttribute("aria-label")).toBe("Ada Lovelace");
    expect(panel?.textContent).toContain("1 of 2");
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Next"]')!.click());
    expect(document.querySelector('[data-side-panel="member"]')?.getAttribute("aria-label")).toBe("Grace Hopper");
  });
});
