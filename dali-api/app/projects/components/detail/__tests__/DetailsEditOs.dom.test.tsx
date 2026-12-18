/** @vitest-environment jsdom */
import { act, createElement } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { DetailsEditOs } from "~/projects/components/detail/DetailsSegments";
import type { LoaderData } from "~/projects/components/detail/types";

const project = {
  calendarEmail: "trail@dali.dartmouth.edu",
  githubTeamSlug: "trail-map",
  slackChannelName: "trail-map",
  repoUrls: ["https://github.com/dali-lab/trail-map"],
  figmaUrls: [],
  paperUrls: ["https://paper.design/file/a", "https://paper.design/file/b"],
  magicPatternsUrls: [],
  deploymentUrl: null,
  deploymentUrlPartnerVisible: false,
  teamGroupEmail: null,
  termCount: 2,
} as unknown as LoaderData["project"];

const CORE_ONLY = ["calendarEmail", "githubTeamSlug", "slackChannelName", "repoUrls"];

async function mount(canEditIntegrations: boolean) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(DetailsEditOs, { project, canEditFinance: false, canEditIntegrations }) },
  ]);
  const { container } = renderDom(createElement(Stub, { initialEntries: ["/"] }));
  await act(async () => {});
  return container;
}

describe("DetailsEditOs", () => {
  it("shows a project member the integration settings as text, with who can change them", async () => {
    const container = await mount(false);
    for (const name of CORE_ONLY) expect(container.querySelector(`[name="${name}"]`)).toBeNull();
    expect(container.textContent).toContain("Core or Admin can change the calendar email, GitHub team, Slack channel and repositories.");
    expect(container.textContent).toContain("trail@dali.dartmouth.edu");
    expect(container.textContent).toContain("https://github.com/dali-lab/trail-map");
    for (const name of ["figmaUrls", "paperUrls", "magicPatternsUrls"]) {
      expect(container.querySelector(`[name="${name}"]`)).not.toBeNull();
    }
    expect(container.querySelector<HTMLTextAreaElement>('[name="paperUrls"]')?.value).toBe(
      "https://paper.design/file/a\nhttps://paper.design/file/b",
    );
    expect(container.querySelector('[name="termCount"]')).not.toBeNull();
  });

  it("gives Core every field", async () => {
    const container = await mount(true);
    for (const name of CORE_ONLY) expect(container.querySelector(`[name="${name}"]`)).not.toBeNull();
    expect(container.textContent).not.toContain("Core or Admin can change");
  });
});
