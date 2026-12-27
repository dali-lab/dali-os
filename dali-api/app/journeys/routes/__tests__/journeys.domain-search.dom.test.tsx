// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({}));
vi.mock("~/journeys/lib/journeys.server", () => ({}));
vi.mock("~/journeys/lib/studio.server", () => ({}));

import DomainJourneys from "../journeys.$domain";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const journey = (id: string, title: string, description = "") => ({ id, title, description, modules: [] });
const summary = (j: ReturnType<typeof journey>) => ({ journey: j, role: null, isPublished: true, creator: null });

const LOADER = {
  domain: { id: "d1", slug: "design", name: "Design" },
  tabs: [{ slug: "design", name: "Design" }],
  published: [
    summary(journey("j1", "Figma basics", "Frames and components")),
    summary(journey("j2", "Design critique", "How to give feedback")),
  ],
  drafts: [{ ...summary(journey("j3", "Motion draft", "Prototyping animation")), role: "owner", isPublished: false }],
  progress: {},
  myJourneys: [
    { id: "m1", title: "Git workflow", domain: { slug: "dev", name: "Development" }, role: "owner", isPublished: true },
    { id: "m2", title: "", domain: { slug: "design", name: "Design" }, role: "editor", isPublished: false },
  ],
  canCreate: false,
  canDuplicate: false,
  moveTargets: [],
  waitingReviews: null,
};

let host: HTMLDivElement;
let root: Root;
async function mount(loaderData: object = LOADER) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <DomainJourneys {...({ loaderData } as unknown as React.ComponentProps<typeof DomainJourneys>)} />
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/"] },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<RouterProvider router={router} />));
}
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const search = () => host.querySelector<HTMLInputElement>("input[aria-label='Search journeys']")!;
async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), value);
    search().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const text = () => host.textContent ?? "";

describe("journeys domain page search", () => {
  it("gives the domain and search the whole row on a phone, with the buttons under it", async () => {
    await mount();
    const group = host.querySelector("header > div")!;
    expect(group.contains(search())).toBe(true);
    expect([...group.classList]).toEqual(expect.arrayContaining(["w-full", "sm:w-auto", "sm:flex-1"]));
    expect(group.classList).not.toContain("flex-1");
  });

  it("puts the domain first in the row, then the search", async () => {
    await mount();
    const row = host.querySelector("header")!;
    const picker = row.querySelector<HTMLElement>('[aria-label="Domain"]')!;
    expect(picker.compareDocumentPosition(search()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers New journey as the page's one filled button to people who can create", async () => {
    await mount();
    expect(text()).not.toContain("New journey");
    act(() => root.unmount());
    host.remove();
    await mount({ ...LOADER, canCreate: true, waitingReviews: 2 });
    const create = [...host.querySelectorAll("button")].find((b) => b.textContent === "New journey")!;
    expect(create.getAttribute("type")).toBe("submit");
    expect(host.querySelector('a[href="/journeys/reviews"]')!.textContent).toBe("Reviews2");
  });

  it("marks a started journey with the shared In progress tag", async () => {
    await mount({ ...LOADER, progress: { j1: { completed: [] } } });
    expect(host.querySelector("article")!.textContent).toContain("In progress");
  });

  it("filters published journeys and drafts by title", async () => {
    await mount();
    await type("figma");
    expect(text()).toContain("Figma basics");
    expect(text()).not.toContain("Design critique");
    expect(text()).not.toContain("Motion draft");
  });

  it("matches the description, ignoring case and surrounding spaces", async () => {
    await mount();
    await type("  PROTOTYPING ");
    expect(text()).toContain("Motion draft");
    expect(text()).not.toContain("Figma basics");
    expect(text()).not.toContain("Design critique");
  });

  it("shows every journey when the search is cleared", async () => {
    await mount();
    await type("figma");
    await type("");
    for (const title of ["Figma basics", "Design critique", "Motion draft"]) expect(text()).toContain(title);
  });

  it("shows the no-match empty state when nothing matches", async () => {
    await mount();
    await type("kubernetes");
    expect(host.querySelector("[data-no-results]")).not.toBeNull();
    expect(text()).toContain("No journeys match");
    expect(text()).not.toContain("No Design journeys yet");
  });

  it("hides the search bar when the domain has no journeys", async () => {
    await mount({ ...LOADER, published: [], drafts: [] });
    expect(search()).toBeNull();
    expect(text()).toContain("No Design journeys yet");
  });

  it("cuts a long description to two lines, with the full text on hover", async () => {
    const long = "From your first line of code at DALI to shipping a ticket on a partner project.";
    await mount({ ...LOADER, published: [summary(journey("j9", "Web foundations", long))], drafts: [] });
    const p = [...host.querySelectorAll("p")].find((el) => el.textContent === long)!;
    expect(p.className).toContain("line-clamp-2");
    expect(p.getAttribute("title")).toBe(long);
  });

});

describe("my journeys column", () => {
  const column = () => host.querySelector<HTMLElement>('aside[aria-label="My journeys"]')!;

  it("lists every journey the viewer can edit, from any domain", async () => {
    await mount();
    const links = [...column().querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/journeys/dev/m1", "/journeys/design/m2/edit"]);
    expect(column().textContent).toContain("Git workflow");
    expect(column().textContent).toContain("Development");
    expect(column().textContent).toContain("Untitled journey");
    expect(column().textContent).toContain("owner");
    expect(column().textContent).toContain("editor");
    expect(column().textContent).toContain("Draft");
  });

  it("is not narrowed by the search", async () => {
    await mount();
    await type("figma");
    expect(column().textContent).toContain("Git workflow");
  });

  it("says what shows up there when the viewer has none", async () => {
    await mount({ ...LOADER, myJourneys: [] });
    expect(column().textContent).toContain("Journeys you own or can edit show up here.");
    expect(column().querySelector("a")).toBeNull();
  });
});
