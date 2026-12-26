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
      ...props,
    }),
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  const steps = [...doc.querySelectorAll("ol > li")].map((li) => li.textContent);
  const actions = [...doc.querySelectorAll("a, button")].map((el) => el.textContent);
  return { doc, text: doc.body.textContent ?? "", tag: doc.querySelector("h2 + span")?.textContent, steps, actions };
}

describe("DomainApplicationCard", () => {
  it.each([
    ["Accepted", "Accepted"],
    ["AcceptedElsewhere", "Placed elsewhere"],
    ["Waitlisted", "Waitlisted"],
    ["Rejected", "Not accepted"],
    ["Withdrawn", "Withdrawn"],
    ["InvitedToInterview", "Interview"],
    ["Pending", "In review"],
    ["InterviewScheduled", "Interview"],
    ["PostInterviewPending", "In review"],
    ["ApplicationOpen", "Not submitted"],
  ])("shows %s as %s beside the domain", (status, label) => {
    const interview = { id: "i", startTime: "2026-11-02T19:00:00Z", endTime: "2026-11-02T19:30:00Z", status: "Scheduled", rescheduleBy: "2026-11-01T00:00:00Z", cancelBy: "2026-11-01T00:00:00Z" };
    expect(render(status, {}, { open: false, interview: status === "InterviewScheduled" ? interview : null }).tag).toBe(label);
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
    const { text, doc } = render("Accepted");
    expect(doc.querySelector('[data-moment="good"] h3')!.textContent).toBe("Congratulations!");
    expect(text).toContain("You're accepted to Developer for Winter 2027. We'll email you about onboarding next.");
    expect(text).not.toMatch(/checklist/i);
  });

  it("skips the onboarding line for people already in the lab", () => {
    const { text } = render("Accepted", { forMembers: true });
    expect(text).toContain("You're accepted to Developer for Winter 2027.");
    expect(text).not.toMatch(/onboarding/i);
  });

  it("reads a sent application as submitted until its window closes", () => {
    expect(render("Pending", {}, { open: true }).tag).toBe("Submitted");
    expect(render("Pending", {}, { open: false }).tag).toBe("In review");
  });

  it("links an unsent open domain to the form and says what is missing", () => {
    const { doc, steps } = render("ApplicationOpen", {}, { open: true, missing: "Portfolio link is missing" });
    const link = doc.querySelector("a")!;
    expect([link.textContent, link.getAttribute("href")]).toEqual(["Finish and submit", "/portal/apply/c1"]);
    expect(steps[0]).toContain("Portfolio link is missing");
  });

  it("offers nothing on a domain that closed unsent", () => {
    const { actions, text } = render("ApplicationOpen", {}, { open: false, closed: true, closeDate: "2026-11-02T04:59:00Z" });
    expect(actions).toEqual([]);
    expect(text).toContain("Developer closed Nov 1 and wasn't submitted.");
  });

  it("keeps interview times behind a button", () => {
    const { actions, text } = render("InvitedToInterview");
    expect(actions).toEqual(["Pick an interview time"]);
    expect(text).not.toContain("Confirm time");
  });

  it("promises an email only to applicants outside the lab", () => {
    expect(render("Pending", {}, { open: false }).text).toContain("We email you when it moves");
    expect(render("Pending", { forMembers: true }, { open: false }).text).not.toContain("We email you");
  });
});
