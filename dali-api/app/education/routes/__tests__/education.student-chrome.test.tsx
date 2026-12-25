import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/education/lib/offering-surface.server", () => ({
  withdrawOfferingAction: vi.fn(),
  loadApply: vi.fn(),
  submitApplyAction: vi.fn(),
  loadAssignment: vi.fn(),
  submitAssignmentAction: vi.fn(),
  loadHub: vi.fn(),
  hubAction: vi.fn(),
  loadMaterialPage: vi.fn(),
}));
vi.mock("~/education/lib/offerings.server", () => ({}));
vi.mock("~/education/lib/course-page.server", () => ({ loadCoursePage: vi.fn(), runCourseAction: vi.fn() }));
vi.mock("~/education/lib/offerings-browse.server", () => ({}));
vi.mock("~/education/lib/offering-page.server", () => ({}));
vi.mock("~/education/lib/apply.server", () => ({}));
vi.mock("~/education/lib/lms.server", () => ({}));
vi.mock("~/education/lib/access.server", () => ({}));
vi.mock("~/education/lib/ce-credits.server", () => ({}));
vi.mock("~/lib/s3.server", () => ({}));
vi.mock("~/components/ApplicantErrorBoundary", () => ({
  ApplicantErrorBoundary: () => createElement("p", null, "applicant-error"),
}));

import { handle as memberAssignmentHandle } from "../education.$offeringId.assignments.$assignmentId";
import { StatusPill } from "../education";
import * as portalEducation from "~/routes/portal.education";
import * as portalOffering from "~/routes/portal.education.$offeringId";
import * as portalApply from "~/routes/portal.education.$offeringId.apply";
import * as portalAssignment from "~/routes/portal.education.$offeringId.assignments.$assignmentId";
import * as portalPage from "~/routes/portal.education.$offeringId.page.$pageId";

describe("member assignment breadcrumb", () => {
  it("points at the Sessions tab, where assignments are listed", () => {
    const trail = memberAssignmentHandle.breadcrumbTrail({
      offeringId: "o1",
      offeringTitle: "Design",
      assignment: { title: "Essay" },
    })!;
    expect(trail[2]).toEqual({ label: "Sessions", to: "/education/o1?tab=sessions" });
  });
});

describe("portal education error boundaries", () => {
  it.each([
    ["landing", portalEducation],
    ["offering", portalOffering],
    ["apply", portalApply],
    ["assignment", portalAssignment],
    ["page", portalPage],
  ])("the %s route keeps errors inside the portal shell", (_name, mod) => {
    const Boundary = (mod as unknown as { ErrorBoundary?: (p: { error: unknown }) => React.ReactElement }).ErrorBoundary;
    expect(Boundary).toBeTypeOf("function");
    expect(renderToStaticMarkup(createElement(Boundary!, { error: new Response("Not found", { status: 404 }) }))).toContain(
      "applicant-error",
    );
  });
});

describe("member education status pill", () => {
  it("uses the portal's human labels instead of raw statuses", () => {
    const label = (status: string) => renderToStaticMarkup(createElement(StatusPill, { status }));
    expect(label("Submitted")).toContain("In review");
    expect(label("Submitted")).not.toContain("Submitted");
    expect(label("Approved")).toContain("Enrolled");
    expect(label("Rejected")).toContain("Not accepted");
  });
});
