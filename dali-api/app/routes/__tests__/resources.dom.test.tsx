// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/resources/lib/resources-page.server", () => ({}));
vi.mock("~/resources/lib/resources.server", () => ({}));
vi.mock("~/components/resources/HubCoverStudio", () => ({
  HubCoverStudio: () => <div role="dialog">Design the banner</div>,
  hubDescription: () => "",
  hubDomainSelectOptions: () => [],
}));

import ResourcesIndex from "~/routes/resources";

const hub = (id: string, title: string, description: string | null = null) => ({ id, title, description, coverUrl: null, published: true });
const open = { id: "d1", name: "Design", taken: false };
const cards = [hub("a", "Getting started", "Your first two weeks"), hub("b", "Design"), hub("c", "Engineering")];

async function mount(data: { cards: unknown[]; domains: unknown[] }) {
  const router = createMemoryRouter([{ id: "r", path: "/resources", element: <ResourcesIndex />, loader: () => data, shouldRevalidate: () => false }], {
    initialEntries: ["/resources"],
    hydrationData: { loaderData: { r: data } },
  });
  const { container } = renderDom(<RouterProvider router={router} />);
  return { container, router };
}
const titles = (el: Element) => [...el.querySelectorAll("li")].map((li) => {
    const read = li.cloneNode(true) as HTMLElement;
    read.querySelectorAll("[aria-hidden]").forEach((art) => art.remove());
    return read.textContent;
  });

beforeEach(() => vi.useRealTimers());

describe("Resources", () => {
  it("counts the hubs and finds one by its name or description", async () => {
    const { container } = await mount({ cards, domains: [] });
    expect(container.textContent).toContain("3 hubs");
    typeInto(container.querySelector("input")!, "two weeks");
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(titles(container)).toEqual(["Getting startedYour first two weeks"]);
    expect(container.textContent).toContain("1 of 3 hubs");
  });

  it("says when nothing matches and clears the search", async () => {
    const { container } = await mount({ cards, domains: [] });
    typeInto(container.querySelector("input")!, "zzz");
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(container.textContent).toContain("No hubs match");
    click([...container.querySelectorAll("[data-no-results] button")][0]);
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(titles(container)).toHaveLength(3);
  });

  it("offers New hub only to someone who can add one", async () => {
    const { container } = await mount({ cards, domains: [open] });
    click(getButton(container, "New hub"));
    expect(document.body.querySelector("[role=dialog]")!.textContent).toBe("Design the banner");
    const other = await mount({ cards, domains: [] });
    expect(other.container.textContent).not.toContain("New hub");
  });

  it("turns New hub off when every domain they lead has one", async () => {
    const { container } = await mount({ cards, domains: [{ ...open, taken: true }] });
    expect(getButton(container, "New hub").getAttribute("aria-disabled")).toBe("true");
  });

  it("has an empty state before the first hub", async () => {
    const { container } = await mount({ cards: [], domains: [open] });
    expect(container.textContent).toContain("No hubs yet");
    expect(getButton(container, "New hub")).toBeTruthy();
  });
});
