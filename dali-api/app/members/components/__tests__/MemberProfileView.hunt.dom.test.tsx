// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { MemberProfileView } from "../MemberProfileView";
import type { ProfilePageData } from "~/members/lib/profile-page.server";

vi.mock("~/components/activities/HuntSpot", () => ({
  HuntSpot: ({ spot }: { spot: string }) => createElement("span", { "data-spot": spot }),
}));

function profileHtml(isSelf: boolean) {
  const data = {
    isSelf,
    canEdit: isSelf,
    member: {
      id: "u1",
      firstName: "Ada",
      lastName: "Lovelace",
      majors: [],
      minors: [],
      askMeAbout: [],
      workExperiences: [],
      domainEligibilities: [],
      createdAt: "2025-01-01T00:00:00.000Z",
      onboardedAt: "2025-01-01T00:00:00.000Z",
    },
    roleLabels: [],
    projectHistory: [],
    allDomains: [],
    allowedLevels: [],
    achievements: [],
    groups: [],
    requests: { coffeeChat: null, resumeReview: null, history: [] },
    openTo: {},
  } as unknown as ProfilePageData;
  const Stub = createRoutesStub([{ path: "*", Component: () => createElement(DialogProvider, null, createElement(MemberProfileView, { data })) }]);
  return renderToStaticMarkup(createElement(Stub, { initialEntries: ["/members/u1"] }));
}

describe("the profile's scavenger hunt spot", () => {
  it("shows on your own profile only", () => {
    expect(profileHtml(true)).toContain('data-spot="profile-complete"');
    const other = profileHtml(false);
    expect(other).toContain("Lovelace");
    expect(other).not.toContain("data-spot");
  });
});
