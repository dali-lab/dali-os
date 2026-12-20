// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react-router", () => ({
  Link: ({ to, children }: { to: string; children: unknown }) => createElement("a", { href: to }, children as never),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

const { DomainApplicationCard } = await import("~/hiring/components/ApplicationTracker");

function render(inferredStatus: string, props: Record<string, unknown> = {}, da: Record<string, unknown> = {}) {
  const html = renderToStaticMarkup(
    createElement(DomainApplicationCard, {
      da: { id: "da1", domainId: "dev", domainName: "Developer", inferredStatus, interview: null, ...da } as never,
      cycleId: "c1",
      cycleName: "Winter 2027",
      slotDurationMinutes: 30,
      viewerTimeZone: "America/New_York",
      onRevalidate: () => {},
      submissionHref: "/portal/application?cycle=c1",
      defaultExpanded: true,
      ...props,
    }),
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  const header = doc.querySelector("button[aria-expanded]")!;
  return { text: doc.body.textContent ?? "", header: header.textContent ?? "", expanded: header.getAttribute("aria-expanded") === "true" };
}

describe("DomainApplicationCard", () => {
  it.each([
    ["Accepted", "Accepted"],
    ["AcceptedElsewhere", "Placed elsewhere"],
    ["Waitlisted", "Waitlisted"],
    ["Rejected", "Not accepted"],
    ["Withdrawn", "Withdrawn"],
    ["InvitedToInterview", "Interview invite"],
    ["Pending", "Under review"],
    ["PostInterviewPending", "Decision pending"],
  ])("shows the %s outcome in the header pill", (status, label) => {
    expect(render(status).header).toContain(label);
  });

  it("explains a domain closed because the applicant was placed in another", () => {
    expect(render("AcceptedElsewhere").text).toContain(
      "You were accepted to another domain this cycle, so your Developer application is closed.",
    );
  });

  it("names the domain when one domain was withdrawn", () => {
    const { text } = render("Withdrawn");
    expect(text).toContain("You withdrew from Developer.");
    expect(text).not.toContain("Winter 2027");
  });

  it("names the domain on a rejection without claims about the pool", () => {
    const { text } = render("Rejected");
    expect(text).toContain("We won't be moving your Developer application forward for Winter 2027.");
    expect(text).not.toMatch(/competitive/i);
  });

  it("keeps the waitlist copy plain, with no interview praise or offer promise", () => {
    const { text } = render("Waitlisted");
    expect(text).toContain("Your Developer application is on the waitlist for Winter 2027.");
    expect(text).not.toMatch(/interview/i);
    expect(text).not.toMatch(/following cycle/i);
  });

  it("tells an accepted applicant their domain and what comes next, with no checklist", () => {
    const { text } = render("Accepted");
    expect(text).toContain("You're accepted to Developer for Winter 2027. We'll email you about onboarding next.");
    expect(text).not.toMatch(/checklist/i);
  });

  it("skips the onboarding line for people already in the lab", () => {
    const { text } = render("Accepted", { forMembers: true });
    expect(text).toContain("You're accepted to Developer for Winter 2027.");
    expect(text).not.toMatch(/onboarding/i);
  });

  it("offers a per-domain withdraw only while the domain is under review", () => {
    const onWithdraw = () => {};
    expect(render("Pending", { onWithdraw }).text).toContain("Withdraw from Developer");
    expect(render("Pending").text).not.toContain("Withdraw from");
    expect(render("InvitedToInterview", { onWithdraw }).text).not.toContain("Withdraw from");
    expect(render("Accepted", { onWithdraw }).text).not.toContain("Withdraw from");
  });

  it("starts collapsed when nothing needs doing and it is not the only card", () => {
    const { expanded, text } = render("Pending", { defaultExpanded: false });
    expect(expanded).toBe(false);
    expect(text).not.toContain("Application pending review");
  });

  it("starts expanded when asked to", () => {
    expect(render("Pending").expanded).toBe(true);
  });

  it("starts expanded when the applicant needs to book an interview", () => {
    expect(render("InvitedToInterview", { defaultExpanded: false }).expanded).toBe(true);
  });

  it("starts expanded for an open domain that hasn't been submitted, not for a closed one", () => {
    expect(render("ApplicationOpen", { defaultExpanded: false }).expanded).toBe(true);
    expect(render("ApplicationOpen", { defaultExpanded: false }, { closed: true }).expanded).toBe(false);
  });
});
