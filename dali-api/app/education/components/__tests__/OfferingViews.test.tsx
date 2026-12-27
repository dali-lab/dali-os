import { PAGE_TITLE_CLASS } from "~/components/PageTitle";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/education/components/OfferingApplyForm", () => ({ OfferingApplyForm: () => createElement("div", null, "apply-form") }));
vi.mock("~/education/components/OfferingCard", () => ({
  TypeBadge: () => createElement("span", null, "type"),
  MyStatusChip: () => createElement("span", null, "status"),
}));
vi.mock("~/education/components/AssignmentWorkArea", () => ({ AssignmentWorkArea: () => createElement("div", null, "work") }));
vi.mock("~/education/components/MaterialPageBody", () => ({ MaterialPageBody: () => createElement("div", null, "body") }));
import { MEMBER_SURFACE, PORTAL_SURFACE } from "~/education/lib/offering-surface";
import { ApplyView } from "../ApplyView";
import { AssignmentView } from "../AssignmentView";
import { OfferingPageView } from "../OfferingPageView";

const html = (el: React.ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, el));

const offering = { id: "o1", title: "Intro", type: "Course" as never, requiresReview: true };

describe("ApplyView", () => {
  const base = { offering, open: false, myStatus: null, questions: [], description: null };

  it("keeps the member frame and links back to the course", () => {
    const out = html(createElement(ApplyView, { ...base, surface: MEMBER_SURFACE }));
    expect(out).toContain("max-w-reading");
    expect(out).toContain(PAGE_TITLE_CLASS);
    expect(out).toContain("bg-card rounded-os-card");
    expect(out).toContain('href="/education/o1"');
    expect(out).toContain("Sign-up isn&#x27;t open");
  });

  it("tells a rejected applicant their sign-up wasn't accepted instead of sending them back to the offering page", () => {
    const out = html(createElement(ApplyView, { ...base, myStatus: "Rejected" as never, surface: PORTAL_SURFACE }));
    expect(out).toContain("Your sign-up wasn&#x27;t accepted");
    expect(out).not.toContain("Check the offering page");
  });

  it("names an application in review and an enrolled student's course link", () => {
    expect(html(createElement(ApplyView, { ...base, myStatus: "Submitted" as never, surface: PORTAL_SURFACE }))).toContain(
      "Your application is in review",
    );
    const approved = html(createElement(ApplyView, { ...base, myStatus: "Approved" as never, surface: PORTAL_SURFACE }));
    expect(approved).toContain('href="/portal/education/o1"');
    expect(approved).toContain("Open course");
  });

  it("keeps the portal frame and links back under the portal base", () => {
    const out = html(createElement(ApplyView, { ...base, surface: PORTAL_SURFACE }));
    expect(out).toContain(PAGE_TITLE_CLASS);
    expect(out).toContain("bg-card rounded-os-card");
    expect(out).toContain('href="/portal/education/o1"');
  });

  it("shows the form when open", () => {
    expect(html(createElement(ApplyView, { ...base, open: true, surface: MEMBER_SURFACE }))).toContain("apply-form");
  });
});

describe("AssignmentView", () => {
  const props = {
    assignment: { title: "Essay", dueAt: null } as never,
    submission: null,
    canSubmit: true,
    collabToken: null,
    userName: "Ada",
  };

  it("shows when it is due in Eastern time, or that there is no due date", () => {
    expect(html(createElement(AssignmentView, { ...props, surface: MEMBER_SURFACE }))).toContain("No due date");
    const due = { ...props, assignment: { title: "Essay", dueAt: "2027-01-21T23:00:00Z" } as never };
    expect(html(createElement(AssignmentView, { ...due, surface: PORTAL_SURFACE }))).toContain("Due Thu, Jan 21, 6:00 PM ET");
  });
});

describe("OfferingPageView", () => {
  const props = {
    page: { id: "p1", title: "Notes", studentEditable: false, content: null },
    collabToken: null,
    userName: "Ada",
  };

  it("shows the editor link only to managers on the member surface", () => {
    const manager = html(createElement(OfferingPageView, { ...props, surface: MEMBER_SURFACE, isManager: true }));
    expect(manager).toContain("Open in editor");
    expect(html(createElement(OfferingPageView, { ...props, surface: MEMBER_SURFACE, isManager: false }))).not.toContain("Open in editor");
  });

});
