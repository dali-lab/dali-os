// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/partners/components/PartnerBoard", () => ({
  PartnerBoard: ({ onOpen }: { onOpen: (id: string) => void }) => <button onClick={() => onOpen("a1")}>Open card</button>,
}));
vi.mock("~/partners/components/PartnerApplicationModal", () => ({ PartnerApplicationModal: () => null }));
vi.mock("~/partners/components/BoardDisplayButton", () => ({
  BoardDisplayButton: ({ onChange }: { onChange: (p: object) => void }) => <button onClick={() => onChange({ showPaused: false })}>Hide paused</button>,
}));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import PartnersApplications from "../core.partners";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());
const wait = async (ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; ) await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
};

it.each([
  ["Open card", "application", "a1"],
  ["Hide paused", "paused", "hide"],
])("keeps a search still on its way to the URL after %s", async (label, key, value) => {
  let first = true;
  const router = createMemoryRouter([
    {
      path: "/",
      Component: PartnersApplications as never,
      loader: async () => {
        if (!first) await new Promise((r) => setTimeout(r, 400));
        first = false;
        return { cards: [], staleDays: 14, domainOptions: [], termOptions: [], currentTermStartIso: null };
      },
    },
  ]);
  renderDom(<ToastProvider><DialogProvider><RouterProvider router={router} /></DialogProvider></ToastProvider>);
  await wait(20);
  typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Search applications"]')!, "kiosk");
  await wait(350);
  await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!.click());
  await wait(900);
  const search = new URLSearchParams(router.state.location.search);
  expect(search.get("q")).toBe("kiosk");
  expect(search.get(key)).toBe(value);
});
