// @vitest-environment jsdom
import { act } from "react";
import { describe, it, expect, vi } from "vitest";
import { RouterProvider, createMemoryRouter, redirect } from "react-router";

vi.mock("~/components/infra/InfraSummaryCard", () => ({
  InfraSummaryCard: () => <div data-testid="infra" />,
}));
vi.mock("~/projects/components/ChartStringPanel", () => ({
  ChartStringPanel: () => <div data-testid="chart-panel" />,
}));
vi.mock("./DetailsSegments", () => ({
  DetailsEditOs: () => <div data-testid="details-edit" />,
}));
vi.mock("./PartnersSection", () => ({ PartnersSection: () => <div data-testid="partners-section" /> }));
const zone = vi.hoisted(() => ({ current: "UTC" }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => zone.current }));

import { renderDom, click } from "~/test-utils/render";
import { ProjectOverview } from "./ProjectOverview";

const member = (id: string, name: string, level = "P1") => ({
  assignmentId: id,
  userId: `u-${id}`,
  name,
  photoUrl: null,
  domain: "Developer",
  domainId: "d1",
  level,
});

const base = {
  project: {
    id: "p1",
    name: "Atlas",
    description: "A field app for rangers.",
    deploymentUrl: "https://trails.dali.app",
    slackChannelName: "proj-trails",
    slackChannelId: "C1",
    repoUrls: ["https://github.com/dali-lab/trails-app"],
    figmaUrls: [],
    partners: [],
  },
  teams: [
    { code: "27W", sortKey: 5, members: [member("a1", "Ada Lovelace"), member("a2", "Alan Turing", "P3")] },
    { code: "26F", sortKey: 4, members: [member("a3", "Grace Old")] },
  ],
  canEdit: false,
  canEditFinance: false,
  canManagePartners: false,
  linkablePartnerOrgs: [],
  domainScopeGrid: [],
  plannedTerms: [
    { id: "t27w", code: "27W", sortKey: 5 },
    { id: "t26f", code: "26F", sortKey: 4 },
  ],
  pisByTerm: { t27w: { userId: "pi1", name: "Grace Hopper" }, t26f: null },
  coreMembers: [{ userId: "pi1", name: "Grace Hopper" }],
  currentTerm: { id: "t27w", code: "27W", sortKey: 5 },
  chartStrings: [],
  allTermOptions: [],
  infra: { card: null, setupErrors: [] },
  overview: { partnerCheckInAt: null, renewalDecisionDueAt: null },
};

const partner = {
  id: "pp1",
  startedAt: null,
  endedAt: null,
  active: true,
  org: {
    id: "o1",
    name: "Green Mountain Parks",
    logoUrl: null,
    website: null,
    contacts: [{ id: "c1", name: "Mary Jackson", email: null, displayRole: null }],
  },
};

function mount(over: Record<string, unknown> = {}, action?: () => unknown) {
  const props = { ...base, ...over } as unknown as Parameters<typeof ProjectOverview>[0];
  const router = createMemoryRouter([{ path: "/", element: <ProjectOverview {...props} />, action }]);
  return renderDom(<RouterProvider router={router} />);
}

const text = (c: HTMLElement) => c.textContent ?? "";
const button = (c: HTMLElement, label: string) =>
  [...c.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

describe("ProjectOverview", () => {
  it("shows the description and a chip for each filled-in link", () => {
    const { container } = mount();
    expect(text(container)).toContain("A field app for rangers.");
    const chips = [...container.querySelectorAll('ul[aria-label="Links"] li')].map((li) => li.textContent);
    expect(chips).toEqual(["trails.dali.app", "#proj-trails", "trails-app"]);
  });

  it("says No links yet when nothing is filled in for a viewer who cannot edit", () => {
    const { container } = mount({
      project: { ...base.project, deploymentUrl: null, slackChannelName: null, repoUrls: [] },
    });
    expect(container.querySelector('ul[aria-label="Links"]')).toBeNull();
    expect(text(container)).toContain("No links yet.");
  });

  it("offers Add link and both Edit buttons only to editors", () => {
    const edits = (c: HTMLElement) => [...c.querySelectorAll("button[aria-label^=Edit]")].map((b) => b.getAttribute("aria-label"));
    const viewer = mount().container;
    expect(button(viewer, "Add link")).toBeUndefined();
    expect(edits(viewer)).toEqual([]);
    const { container } = mount({ canEdit: true });
    expect(button(container, "Add link")).toBeDefined();
    expect(edits(container)).toEqual(["Edit description", "Edit project details"]);
  });

  it("opens the link editor from Add link", () => {
    const { container } = mount({ canEdit: true });
    click(button(container, "Add link")!);
    expect(document.querySelector('[data-testid="details-edit"]')).not.toBeNull();
    expect(document.querySelector('input[name="intent"][value="details"]')).not.toBeNull();
  });

  it("opens the same editor from Project details", () => {
    const { container } = mount({ canEdit: true });
    click(container.querySelector('[aria-label="Edit project details"]')!);
    expect(document.querySelector('[data-testid="details-edit"]')).not.toBeNull();
  });

  it("posts the description edit with the description intent", () => {
    const { container } = mount({ canEdit: true });
    click(button(container, "Edit")!);
    expect(container.querySelector('input[name="intent"][value="description"]')).not.toBeNull();
    expect(container.querySelector("textarea[name=description]")).not.toBeNull();
  });

  it("lists the current term's team with its count and a Mentor badge", () => {
    const { container } = mount();
    expect(text(container)).toContain("2 members, 27W");
    expect(text(container)).toContain("Ada Lovelace");
    expect(text(container)).toContain("Mentor");
    expect(text(container)).not.toContain("Grace Old");
  });

  it("falls back to the latest staffed term with a plain label", () => {
    const { container } = mount({ teams: [base.teams[1]] });
    expect(text(container)).toContain("Showing 26F. Nobody is staffed for 27W yet.");
    expect(text(container)).toContain("Grace Old");
  });

  it("shows past terms only after Past terms is clicked", () => {
    const { container } = mount();
    expect(text(container)).not.toContain("Grace Old");
    click(button(container, "Past terms")!);
    expect(text(container)).toContain("Grace Old");
    expect(button(container, "Hide past terms")).toBeDefined();
  });

  it("shows the principal investigator, with Change only for Core", () => {
    expect(text(mount().container)).toContain("Grace Hopper");
    expect(button(mount().container, "Change")).toBeUndefined();
    const { container } = mount({ canEditFinance: true });
    click(button(container, "Change")!);
    expect(document.querySelector('input[name="intent"][value="pi"]')).not.toBeNull();
    expect(document.querySelector('input[name="termId"][value="t27w"]')).not.toBeNull();
  });

  it("hides the principal investigator card from members when none is set", () => {
    const { container } = mount({ pisByTerm: { t27w: null } });
    expect(text(container)).not.toContain("Principal investigator");
  });

  it("keeps For Core, the chart string and the activity log away from members", () => {
    const { container } = mount();
    expect(text(container)).not.toContain("For Core");
    expect(text(container)).not.toContain("Payroll chart string");
    expect(container.querySelector('a[href="/admin/insights/audit-log?targetId=p1"]')).toBeNull();
  });

  it("shows Core the current chart string, Manage and the activity log", () => {
    const { container } = mount({
      canEditFinance: true,
      chartStrings: [
        { id: "c1", termId: "t27w", termCode: "27W", normalized: "20.330.161028.128512.3000", type: "GL", isCurrent: true },
        { id: "c0", termId: "t26f", termCode: "26F", normalized: "x", type: "GL", isCurrent: true },
      ],
    });
    expect(text(container)).toContain("Payroll chart string");
    expect(text(container)).toContain("20.330.161028.128512.3000");
    expect(text(container)).toContain("GL, 27W, 1 earlier term");
    expect(container.querySelector('a[href="/admin/insights/audit-log?targetId=p1"]')).not.toBeNull();
    click(button(container, "Manage")!);
    expect(document.querySelector('[data-testid="chart-panel"]')).not.toBeNull();
  });

  it("says when the current term has no chart string", () => {
    const { container } = mount({ canEditFinance: true });
    expect(text(container)).toContain("None for 27W");
  });

  it("renders the infrastructure section in the side column", () => {
    const { container } = mount();
    expect(container.querySelector("aside [data-testid=infra]")).not.toBeNull();
  });

  it("shows no Partner card without a linked partner", () => {
    expect(text(mount().container)).not.toContain("Partner page");
  });

  it("shows the partner, its contact and a partner-view link to members", () => {
    const { container } = mount({ project: { ...base.project, partners: [partner] } });
    expect(text(container)).toContain("Green Mountain Parks");
    expect(text(container)).toContain("Contact: Mary Jackson");
    expect(container.querySelector('a[href="/projects/p1/partner-view"]')).not.toBeNull();
  });

  it("links Core to the organization in the CRM", () => {
    const { container } = mount({ canEditFinance: true, project: { ...base.project, partners: [partner] } });
    expect(container.querySelector('a[href="/core/partners/orgs/o1"]')).not.toBeNull();
  });

  it("ignores an ended partnership", () => {
    const ended = { ...partner, endedAt: "2026-01-01T00:00:00.000Z" };
    expect(text(mount({ project: { ...base.project, partners: [ended] } }).container)).not.toContain(
      "Green Mountain Parks",
    );
  });

  it("shows the next check-in only when one is scheduled", () => {
    const withPartner = { ...base.project, partners: [partner] };
    expect(text(mount({ project: withPartner }).container)).not.toContain("Next check-in");
    const { container } = mount({
      project: withPartner,
      overview: { partnerCheckInAt: "2026-12-09T15:00:00.000Z", renewalDecisionDueAt: null },
    });
    expect(text(container)).toContain("Next check-in");
    expect(text(container)).toContain("Wed, Dec 9");
  });

  it("shows the renewal decision date to Core only", () => {
    const overview = { partnerCheckInAt: null, renewalDecisionDueAt: "2027-01-15T12:00:00.000Z" };
    const project = { ...base.project, partners: [partner] };
    expect(text(mount({ project, overview }).container)).not.toContain("Decision due");
    expect(text(mount({ project, overview, canEditFinance: true }).container)).toContain("Decision due Jan 15");
  });

  it.each(["America/New_York", "America/Los_Angeles"])("shows the renewal day that was picked to someone in %s", (tz) => {
    zone.current = tz;
    const overview = { partnerCheckInAt: null, renewalDecisionDueAt: "2027-01-20T00:00:00.000Z" };
    const project = { ...base.project, partners: [partner] };
    const { container } = mount({ project, overview, canEditFinance: true });
    zone.current = "UTC";
    expect(text(container)).toContain("Decision due Jan 20");
  });

  it("shows every contact with a way to email them", () => {
    const org = { ...partner.org, contacts: [...partner.org.contacts, { id: "c2", name: "Kay Mills", email: "kay@example.org", displayRole: "Lead" }] };
    const { container } = mount({ project: { ...base.project, partners: [{ ...partner, org }] } });
    expect(text(container)).toContain("Contact: Mary JacksonKay Mills, Lead");
    expect(container.querySelector('a[href="mailto:kay@example.org"]')).not.toBeNull();
  });

  it("lists the project's details, with a dash for what is missing, with the rest one click away", () => {
    const { container } = mount({ project: { ...base.project, calendarEmail: null, githubTeamSlug: "atlas", teamGroupEmail: "atlas@example.org", termCount: 2 } });
    expect(text(container)).toContain("Calendar email—");
    expect(text(container)).toContain("GitHub teamatlas");
    expect(text(container)).not.toContain("Terms required");
    click(button(container, "Additional details")!);
    expect(text(container)).toContain("Terms required2 terms");
    expect(container.querySelector('a[href="mailto:atlas@example.org"]')).not.toBeNull();
  });

  it("lets Core manage partners, linked or not, and nobody else", () => {
    expect(mount().container.querySelector('[aria-label="Manage partners"]')).toBeNull();
    const { container } = mount({ canManagePartners: true });
    expect(text(container)).toContain("No partner yet.");
    click(container.querySelector('[aria-label="Manage partners"]')!);
    expect(document.querySelector('[data-testid="partners-section"]')).not.toBeNull();
  });
});

describe("the details dialog", () => {
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
  const dialogForm = () => document.querySelector<HTMLFormElement>("[role=dialog] form");
  const openAndSave = async (answer: () => unknown) => {
    const { container } = mount({ canEdit: true }, answer);
    click(container.querySelector('[aria-label="Edit project details"]')!);
    act(() => dialogForm()!.requestSubmit());
    await settle();
  };

  it("stays open and says why when the save is refused", async () => {
    await openAndSave(() => ({ error: "That link doesn't work." }));
    expect(dialogForm()).not.toBeNull();
    expect(dialogForm()!.textContent).toContain("That link doesn't work.");
  });

  it("closes once the save goes through", async () => {
    let answer!: (v: unknown) => void;
    await openAndSave(() => new Promise((resolve) => (answer = resolve)));
    expect(dialogForm()).not.toBeNull();
    answer(redirect("/"));
    await settle();
    expect(dialogForm()).toBeNull();
  });
});
