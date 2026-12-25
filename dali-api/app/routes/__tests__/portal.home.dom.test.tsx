// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useLoaderData: () => state.data,
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/member-landing.server", () => ({ memberLandingFor: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ getActiveCycles: vi.fn() }));
vi.mock("~/hiring/lib/public-hiring-events.server", () => ({ upcomingPublicHiringEvents: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({ listCatalog: vi.fn(), registrationOpen: vi.fn() }));

import PortalHome from "../portal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(data: Record<string, unknown>) {
  state.data = { firstName: "Ada", hasApplications: false, hiringEvents: [], cycles: [], courses: [], offerings: [], teaching: { offerings: [] }, ...data };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(MemoryRouter, null, createElement(PortalHome as never))));
}

const link = (text: string) => [...container.querySelectorAll("a")].find((a) => a.textContent?.includes(text));

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("portal home", () => {
  it("points someone who never applied at education, not past applications", () => {
    mount({});
    expect(link("My applications")).toBeUndefined();
    expect(link("See all")).toBeUndefined();
    expect(link("Browse education")?.getAttribute("href")).toBe("/portal/education?tab=browse");
  });

  it("links to my applications when there are some", () => {
    mount({ hasApplications: true });
    expect(link("My applications")?.getAttribute("href")).toBe("/portal/applications");
    expect(link("See all")?.getAttribute("href")).toBe("/portal/applications");
  });

  const cycle = {
    id: "c1", name: "Winter 2027", open: true, closeDate: null, someCloseEarlier: false, applicationStatus: "Submitted",
    applyHref: "/portal/apply/c1", trackHref: "/portal/hiring?cycle=c1",
    domains: [{ id: "d1", name: "Design", status: "Pending", open: true, closeDate: null }],
  };

  it("greets by name and promises an email only to someone with an application in", () => {
    mount({});
    expect(container.querySelector("h1")?.textContent).toBe("Welcome, Ada");
    expect(container.textContent).toContain("Nothing is waiting on you.");
    expect(container.textContent).not.toContain("We email you");
    act(() => root.unmount());
    mount({ cycles: [cycle] });
    expect(container.textContent).toContain("Nothing is waiting on you. We email you when that changes.");
  });

  it("puts what is waiting first with its one action", () => {
    mount({ courses: [{ id: "o1", title: "Intro to React", openAssignments: 3 }] });
    expect(container.textContent).toContain("3 open assignments");
    expect(link("Open course")?.getAttribute("href")).toBe("/portal/education/o1/hub");
  });

  it("offers to apply to an open cycle not started", () => {
    mount({ cycles: [{ ...cycle, applicationStatus: null, domains: [] }] });
    expect(link("Apply")?.getAttribute("href")).toBe("/portal/apply/c1");
  });

  it("shows my status on a course, or that it is open", () => {
    mount({ offerings: [{ id: "o1", title: "React", detail: "Workshop", myStatus: "Waitlisted" }, { id: "o2", title: "Figma", detail: "Workshop", myStatus: null }] });
    expect(link("React")?.getAttribute("href")).toBe("/portal/education/o1");
    expect(container.textContent).toMatch(/Waitlist[\s\S]*Open for sign-up/);
  });

  it("links an instructor to each course they teach", () => {
    mount({ teaching: { offerings: [{ id: "t1", title: "Figma" }, { id: "t2", title: "Git" }] } });
    expect(link("Git")?.getAttribute("href")).toBe("/education/manage/t2");
    expect(link("Manage offerings")?.getAttribute("href")).toBe("/education/manage");
  });

  it("hides the events section when there are none", () => {
    mount({});
    expect(container.textContent).not.toContain("Upcoming events");
  });

  it("lists upcoming events in Eastern time", () => {
    mount({
      hiringEvents: [
        {
          id: "e1",
          kind: "InfoSession",
          title: "Info night",
          startsAt: "2026-12-20T23:00:00.000Z",
          endsAt: "2026-12-21T00:00:00.000Z",
          location: "Sudikoff",
        },
      ],
    });
    expect(container.textContent).toContain("Upcoming events");
    expect(container.textContent).toContain("Info night");
    expect(container.textContent).toContain("Info session · Sun, Dec 20, 6:00 PM ET · Sudikoff");
  });
});
