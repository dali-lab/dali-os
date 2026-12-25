// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

const post = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("../../../lib/partner-detail-fetch", () => ({ postPartnerApplicationIntent: post }));
vi.mock("../ContractPanel", () => ({ ContractPanel: () => null }));
vi.mock("../FinancePanel", () => ({ FinancePanel: () => null }));

import { PropertyRail } from "../PropertyRail";

const application = {
  id: "a1", stage: "New", applicant: { id: "c1", name: "Ada", email: "ada@example.com" }, partner: null, resultingProjectId: null, piUserId: "u1",
  source: "Website", nextStep: "Call back", nextStepDueAt: "2020-03-04T00:00:00.000Z", holdUntil: "2020-05-06T00:00:00.000Z",
  targetTerms: [{ id: "t1", code: "27W" }], summary: "", domains: [],
};
const mount = (canEdit: boolean) =>
  renderDom(
    <MemoryRouter><ToastProvider><DialogProvider>
      <PropertyRail application={application as never} canEdit={canEdit} sections="status" domainOptions={[]} contractDocuments={[]} contract={{} as never}
        termOptions={[{ id: "t1", code: "27W" }]} coreMembers={[{ userId: "u1", name: "Grace" }, { userId: "u2", name: "Lin" }]} onChanged={() => {}} />
    </DialogProvider></ToastProvider></MemoryRouter>,
  ).container;

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => vi.unstubAllGlobals());

it("writes the day it was given, whatever the time zone, for someone who can only read", () => {
  const text = mount(false).textContent!;
  expect(text).toContain("Call back, due Mar 4, 2020");
  expect(text).toContain("May 6, 2020");
  expect(text).toContain("None yet");
});

it("shows the value itself as the control, and saves a pick", async () => {
  const el = mount(true);
  const pi = el.querySelector<HTMLElement>('button[aria-label^="PI"]')!;
  expect(pi.textContent).toContain("Grace");
  await act(async () => pi.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent!.includes("Lin"))!.click());
  expect(post).toHaveBeenCalledWith("a1", "pi", { piUserId: "u2" });
});
