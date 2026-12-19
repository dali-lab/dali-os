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
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/education/lib/offerings.server", () => ({ listCatalog: vi.fn(), registrationOpen: vi.fn() }));

import PortalHome from "../portal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const education = { openOfferings: 0, enrolledCount: 0, pendingCount: 0, openAssignments: 0 };

function mount(data: Record<string, unknown>) {
  state.data = { firstName: "Ada", hasApplications: false, hiringEvents: [], hiring: { cycles: [] }, education, teaching: { offerings: [] }, ...data };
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
    expect(link("View my applications")).toBeUndefined();
    expect(link("Browse education")?.getAttribute("href")).toBe("/portal/education?tab=browse");
  });

  it("links to my applications when there are some", () => {
    mount({ hasApplications: true });
    expect(link("View my applications")?.getAttribute("href")).toBe("/portal/applications");
  });

  it("shows the open assignment count once, without calling them due", () => {
    mount({ education: { ...education, enrolledCount: 1, openAssignments: 3 } });
    const text = container.textContent ?? "";
    expect(text).toContain("You're enrolled in 1 course, with 3 open assignments.");
    expect(text.match(/3 open assignment/g)).toHaveLength(1);
    expect(text).not.toContain("due");
    expect(text).not.toContain("—");
  });

  it("links the pending chip to my applications", () => {
    mount({ education: { ...education, openOfferings: 1, pendingCount: 2 } });
    expect(link("2 applications pending")?.getAttribute("href")).toBe("/portal/applications");
  });

  it("hides the events section when there are none", () => {
    mount({});
    expect(container.textContent).not.toContain("Upcoming events");
  });

  it("lists upcoming events in the student's zone", () => {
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
    expect(container.textContent).toContain("Info session · Dec 20, 2026 at 6:00 PM · Sudikoff");
  });
});
