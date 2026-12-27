// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({ listMyApplications: vi.fn() }));
vi.mock("react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: unknown }) =>
    createElement("a", { href: to, ...rest }, children as never),
  redirect: vi.fn(),
  useLoaderData: () => state.data,
}));

import PortalApplications from "~/routes/portal.applications";

beforeEach(() => {
  state.data = { educationApps: [], hiring: [] };
});

describe("portal.applications rows", () => {
  it("puts each domain's status beside its name and keeps the certificate link", () => {
    state.data = {
      hiring: [{
        id: "a1",
        href: "/portal/hiring?cycle=c1",
        cycleName: "Winter 2027",
        note: "Submitted Dec 20",
        domains: [
          { id: "d1", domainName: "Engineering", status: "InterviewScheduled", open: false },
          { id: "d2", domainName: "Design", status: "Pending", open: true },
        ],
      }],
      educationApps: [{
        id: "e1", offeringId: "o1", offeringTitle: "Intro to React", offeringType: "Miniseries",
        status: "Approved", submittedAt: "2026-12-05T17:00:00Z", certificateId: "cert1",
      }],
    };
    const doc = new DOMParser().parseFromString(renderToStaticMarkup(createElement(PortalApplications)), "text/html");
    expect([...doc.querySelectorAll("li li")].map((li) => li.textContent)).toEqual(["EngineeringInterview", "DesignSubmitted"]);
    expect([...doc.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["DALI Lab", "Education"]);
    expect(doc.body.textContent).toContain("Applied Dec 5");
    const facts = [...doc.querySelectorAll("div")].find((d) => d.textContent?.startsWith("Miniseries"))!;
    expect(facts.classList).toContain("sm:ml-auto");
    expect(doc.querySelector('a[href="/education/certificates/cert1"]')?.textContent).toBe("Certificate");
  });
});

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
