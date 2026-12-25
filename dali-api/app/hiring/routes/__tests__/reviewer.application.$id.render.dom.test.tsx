// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";

const loaderData = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const viewerProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/lib/db.server");
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useLoaderData: () => loaderData.current,
  useFetcher: () => ({ submit: vi.fn(), data: undefined, state: "idle" }),
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("~/hiring/components/ApplicationViewer", () => ({
  ApplicationViewer: (props: Record<string, unknown>) => {
    viewerProps.current = props;
    return null;
  },
}));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock("~/components/collab/PresenceBar", () => ({ PresenceBar: () => null }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEmailPanel: () => null }));
vi.mock("~/education/components/EducationEngagementPanel", () => ({ EducationEngagementPanel: () => null }));
vi.mock("~/hiring/components/ApplicationEventsPanel", () => ({ ApplicationEventsPanel: () => null }));
vi.mock("~/hiring/components/PriorApplicationsPanel", () => ({ PriorApplicationsPanel: () => null }));

const { default: ReviewerApplicationReview } = await import("~/hiring/routes/reviewer.application.$id");

describe("reviewer application page", () => {
  it("renders and hands the loader's reference labels to the application viewer", () => {
    const referenceLabels = { d1: "Design" };
    loaderData.current = {
      application: {
        id: "app-1",
        user: { firstName: "Ada", lastName: "Lovelace" },
        applicationCycle: { id: "cy-1", name: "26F", generalRubricVersion: null, hasChallenges: false, domains: [] },
        applicationFormVersion: { questions: [] },
        domainApplications: [],
      },
      reviewer: { id: "rev-1" },
      existingReview: null,
      upNext: { left: 0, next: null },
      educationEngagement: [],
      hiringEventEngagement: [],
      priorApplications: [],
      emailEngagement: null,
      blinded: false,
      collabToken: null,
      userName: "Reviewer",
      currentUserId: "u-1",
      presencePhotoUrl: null,
      presenceSubtitle: null,
      referenceLabels,
    };
    const { container } = renderDom(createElement(MemoryRouter, null, createElement(ReviewerApplicationReview)));
    expect(container.textContent).toContain("Ada Lovelace");
    expect(viewerProps.current?.referenceLabels).toEqual(referenceLabels);
  });
});
