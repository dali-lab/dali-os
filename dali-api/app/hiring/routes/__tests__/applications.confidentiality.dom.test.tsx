// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), isCore: vi.fn() }));
vi.mock("~/hiring/lib/anonymization.server", () => ({ domainApplicationBlindLabels: vi.fn(), blindUser: vi.fn() }));
vi.mock("~/hiring/lib/email-engagement.server", () => ({ getEngagementSummaries: vi.fn() }));

import ApplicationsDatabase from "~/hiring/routes/applications";

async function show(confidentialityRequired: "unsigned" | "no_agreement") {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ToastProvider><DialogProvider><ApplicationsDatabase /></DialogProvider></ToastProvider>,
      loader: () => ({
        gate: "confidentiality",
        isCore: false,
        cycles: [
          { id: "c1", name: "Fall hiring", status: "UnderReview" },
          { id: "c2", name: "Spring hiring", status: "Completed" },
        ],
        selectedCycleId: "c1",
        selectedCycleName: "Fall hiring",
        confidentialityRequired,
      }),
    },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
  return container;
}

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => vi.unstubAllGlobals());

describe("Applications before the agreement is signed", () => {
  it("asks for the signature, comes back to the same cycle, and still lets you switch cycles", async () => {
    const page = await show("unsigned");
    const sign = [...page.querySelectorAll("a")].find((a) => a.textContent === "Sign agreement");
    expect(sign?.getAttribute("href")).toBe(
      `/hiring/cycles/c1/confidentiality?next=${encodeURIComponent("/hiring/applications?cycle=c1")}`,
    );
    expect([...page.querySelectorAll("button")].some((b) => b.textContent?.includes("Fall hiring"))).toBe(true);
    expect(page.querySelector("input")).toBeNull();
  });

  it("says it is waiting on the hiring lead when there is no agreement yet", async () => {
    const page = await show("no_agreement");
    expect(page.textContent).toContain("Fall hiring is hidden until the hiring lead adds a confidentiality agreement.");
    expect(page.textContent).not.toContain("Sign agreement");
  });
});
