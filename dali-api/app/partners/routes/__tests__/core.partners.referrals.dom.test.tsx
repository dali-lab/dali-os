// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/partners/lib/referrals.server", () => ({ listReferralsForCore: vi.fn() }));

import { renderDom } from "~/test-utils/render";
import PartnerReferralsList from "../core.partners.referrals";

const referral = (over: Record<string, unknown>) => ({
  id: "r1", partnerName: "Ada", partnerEmail: null, partnerOrgName: "Hood", referrerName: "Mira", tier: "Warm", status: "Sent", createdAt: "2026-12-01T00:00:00Z", ...over,
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

async function mount(path: string) {
  const Stub = createRoutesStub([
    {
      path: "/core/partners/referrals",
      Component: PartnerReferralsList as never,
      HydrateFallback: () => null,
      loader: () => ({ referrals: [referral({}), referral({ id: "r2", partnerName: "Grace", status: "DaliCalled" }), referral({ id: "r3", partnerName: "Lin", status: "Project" })] }),
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={[`/core/partners/referrals${path}`]} />);
  await settle();
  return container;
}
const names = (el: Element) => [...el.querySelectorAll("tbody a")].map((a) => a.textContent);

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

describe("the referrals list", () => {
  it("shows each status as a tag with the dot it has on the referral's own page", async () => {
    const el = await mount("");
    const tags = [...el.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td:last-child")!);
    expect(tags.map((t) => t.textContent)).toEqual(["New", "DALI called", "Now a project"]);
    expect(tags.map((t) => t.querySelector("[class*=bg-os-dot]")!.className.match(/bg-os-dot-\w+/)![0])).toEqual(["bg-os-dot-active", "bg-os-dot-waiting", "bg-os-dot-done"]);
  });

  it("filters by status from the address, and says when none match", async () => {
    const el = await mount("?status=Sent,Project");
    expect(names(el)).toEqual(["Ada", "Lin"]);
    expect(el.textContent).toContain("2 of 3 referrals");
    const none = await mount("?status=Applied");
    expect(names(none)).toEqual([]);
    expect(none.querySelector("[data-no-results]")).not.toBeNull();
  });
});
