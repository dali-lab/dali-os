// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({ listMyApplications: vi.fn() }));
vi.mock("react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: unknown }) =>
    createElement("a", { href: to, ...rest }, children as never),
  redirect: vi.fn(),
  useLoaderData: () => ({ educationApps: [], hiring: [] }),
}));

import PortalApplications from "~/routes/portal.applications";

describe("portal.applications empty state", () => {
  it("offers ways to apply when there are no applications yet", () => {
    const doc = new DOMParser().parseFromString(renderToStaticMarkup(createElement(PortalApplications)), "text/html");
    expect(doc.body.textContent).toContain("You haven't applied to anything yet");
    expect(doc.body.textContent).not.toContain("—");
    expect([...doc.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Apply to DALI", "/portal/hiring"],
      ["Browse courses", "/portal/education?tab=browse"],
    ]);
    expect(doc.querySelector("[data-empty-state-art]")).not.toBeNull();
  });
});
