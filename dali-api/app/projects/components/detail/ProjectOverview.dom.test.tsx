// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, it, expect, vi } from "vitest";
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
const doc = vi.hoisted(() => ({ props: null as Record<string, any> | null }));
vi.mock("~/components/doc/DocEditor", () => ({
  DocEditor: (props: Record<string, any>) => {
    doc.props = props;
    return <div data-testid="doc-editor" />;
  },
}));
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
    summary: null,
    description: "A field app for rangers.",
    links: [],
    deploymentUrl: "https://trails.dali.app",
    slackChannelName: "proj-trails",
    slackChannelId: "C1",
    repoUrls: ["https://github.com/dali-lab/trails-app"],
    figmaUrls: [],
    calendarEmail: null,
    githubTeamSlug: null,
    teamGroupEmail: null,
    termCount: 2,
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
  keyDocuments: [],
  schedule: [],
  whatsNew: [],
  currentUserId: "viewer",
  collab: { token: "t", userName: "Viewer", userId: "viewer" },
};

const plain = { note: null, href: null, joinUrl: null, notesHref: null };
const schedule = [
  {
    key: "m1",
    title: "Team meeting",
    at: "2027-01-07T16:00:00.000Z",
    allDay: false,
    weekly: true,
    note: "Sudikoff 006",
    href: "/calendar/meeting/m1",
    joinUrl: "https://zoom.us/j/1",
    notesHref: "/documents/n1",
  },
  { ...plain, key: "m2", title: "Partner meeting", at: "2027-01-11T14:00:00.000Z", allDay: false, weekly: false, joinUrl: "https://zoom.us/j/2" },
  { ...plain, key: "sprint", title: "Next sprint starts", at: "2027-01-13T00:00:00.000Z", allDay: true, weekly: true },
];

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

const CHANGE_PI = '[aria-label="Change principal investigator"]';
const rows = (c: HTMLElement, label: string) =>
  [...c.querySelectorAll(`ul[aria-label="${label}"] li`)].map((li) => li.textContent);

beforeEach(() => void (doc.props = null));

describe("ProjectOverview", () => {
  it("shows the description and a row for each filled-in link, with what it opens", () => {
    const { container } = mount();
    expect(text(container)).toContain("A field app for rangers.");
    expect(rows(container, "Links")).toEqual(["Live sitetrails.dali.app", "#proj-trailsSlack", "trails-appGitHub"]);
  });

  it("says when partners can open the live site", () => {
    const note = "Partners can open this link";
    expect(text(mount().container)).not.toContain(note);
    expect(text(mount({ project: { ...base.project, deploymentUrlPartnerVisible: true } }).container)).toContain(note);
  });

  it("folds three or more repositories into one row that opens", () => {
    const repoUrls = ["a", "b", "c"].map((r) => `https://github.com/dali-lab/${r}`);
    const { container } = mount({ project: { ...base.project, repoUrls } });
    expect(rows(container, "Links").slice(2)).toEqual(["Code3 repos"]);
    click(container.querySelector('ul[aria-label="Links"] button')!);
    expect(rows(container, "Links").slice(3)).toEqual(["aGitHub", "bGitHub", "cGitHub"]);
  });

  it("lists key documents under the links", () => {
    const { container } = mount({
      keyDocuments: [{ id: "d1", label: "Statement of work", meta: "27W", href: "/documents/d1" }],
    });
    expect(rows(container, "Documents")).toEqual(["Statement of work27W"]);
    expect(container.querySelector('a[href="/documents/d1"]')).not.toBeNull();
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
    expect(edits(container)).toEqual(["Edit About", "Edit Live site", "Edit trails-app", "Edit project details"]);
  });

  const field = (name: string) => document.querySelector<HTMLInputElement>(`[role=dialog] input[name="${name}"]`);
  const guide = { id: "l1", url: "https://brand.example.org/guide", label: "Brand guide", renames: false };
  const withLink = { ...base.project, links: [guide] };

  it("adds a link by its address and an optional name", () => {
    const { container } = mount({ canEdit: true });
    click(button(container, "Add link")!);
    expect(field("intent")!.value).toBe("link-save");
    expect(field("linkId")).toBeNull();
    expect(field("url")!.value).toBe("");
    expect(field("label")!.value).toBe("");
    expect(button(document.body, "Remove link")).toBeUndefined();
  });

  it("opens an added link with its address, name and Remove", () => {
    const { container } = mount({ canEdit: true, project: withLink });
    expect(rows(container, "Links")).toContain("Brand guidebrand.example.org");
    click(container.querySelector('[aria-label="Edit Brand guide"]')!);
    expect(field("linkId")!.value).toBe("l1");
    expect(field("url")!.value).toBe(guide.url);
    expect(field("label")!.value).toBe("Brand guide");
    expect(button(document.body, "Remove link")!.getAttribute("value")).toBe("link-remove");
  });

  it("only renames a link that Details holds", () => {
    const { container } = mount({ canEdit: true });
    click(container.querySelector('[aria-label="Edit Live site"]')!);
    expect(field("intent")!.value).toBe("link-rename");
    expect(field("url")!.type).toBe("hidden");
    expect(field("url")!.value).toBe("https://trails.dali.app");
    expect(button(document.body, "Remove link")).toBeUndefined();
  });

  it("closes the link dialog once saved and keeps it open with the reason when turned down", async () => {
    for (const [result, open] of [[{ ok: true }, false], [{ error: "That link is already here." }, true]] as const) {
      const { container, unmount } = mount({ canEdit: true, project: withLink }, () => result);
      click(container.querySelector('[aria-label="Edit Brand guide"]')!);
      await act(async () => click(button(document.body, "Save")!));
      await act(async () => {});
      expect(document.querySelector("[role=dialog]") !== null).toBe(open);
      if (open) expect(document.querySelector("[role=dialog]")!.textContent).toContain("That link is already here.");
      unmount();
    }
  });

  it("edits the project's details from Details", () => {
    const { container } = mount({ canEdit: true });
    click(container.querySelector('[aria-label="Edit project details"]')!);
    expect(document.querySelector('[data-testid="details-edit"]')).not.toBeNull();
  });

  it("opens the About room to edit, then keeps showing it read-only", () => {
    const { container } = mount({ canEdit: true });
    expect(doc.props).toBeNull();
    click(container.querySelector('[aria-label="Edit About"]')!);
    expect(doc.props).toMatchObject({ editable: true, collab: { documentName: "projectAbout:p1:body", token: "t" } });
    expect(text(container)).toContain("Everyone in the lab can read this.");
    click(button(container, "Done")!);
    expect(doc.props).toMatchObject({ editable: false });
    expect(text(container)).not.toContain("Add a section");
  });

  it("tells editors that a current partner can read About", () => {
    const { container } = mount({ canEdit: true, project: { ...base.project, partners: [partner] } });
    click(container.querySelector('[aria-label="Edit About"]')!);
    expect(text(container)).toContain("Everyone in the lab and the partner can read this.");
  });

  it("offers the sections About doesn't have yet and adds the one picked", () => {
    const { container } = mount({ canEdit: true });
    click(container.querySelector('[aria-label="Edit About"]')!);
    const editor = {
      document: [{ id: "b1", type: "paragraph", content: [] }],
      insertBlocks: vi.fn(() => [{ id: "h" }, { id: "p" }]),
      removeBlocks: vi.fn(),
      setTextCursorPosition: vi.fn(),
      focus: vi.fn(),
    };
    act(() => doc.props!.onEditorReady(editor));
    act(() => doc.props!.onChange([{ type: "heading", content: [{ type: "text", text: "this term", styles: {} }], children: [] }]));
    expect(button(container, "This term")).toBeUndefined();
    expect(button(container, "Words we use")).toBeDefined();
    click(button(container, "How we work")!);
    expect(editor.insertBlocks).toHaveBeenCalledWith(
      [expect.objectContaining({ type: "heading", content: "How we work" }), { type: "paragraph" }],
      editor.document[0],
      "after",
    );
    expect(editor.removeBlocks).toHaveBeenCalledWith([editor.document[0]]);
    expect(editor.setTextCursorPosition).toHaveBeenCalledWith({ id: "p" }, "start");
  });

  it("can't open About without a session token", () => {
    const { container } = mount({ canEdit: true, collab: null });
    click(container.querySelector('[aria-label="Edit About"]')!);
    expect(doc.props).toBeNull();
    expect(text(container)).toContain("A field app for rangers.");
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
    expect(mount().container.querySelector(CHANGE_PI)).toBeNull();
    const { container } = mount({ canEditFinance: true });
    click(container.querySelector(CHANGE_PI)!);
    expect(document.querySelector('input[name="intent"][value="pi"]')).not.toBeNull();
    expect(document.querySelector('input[name="termId"][value="t27w"]')).not.toBeNull();
  });

  it("lets Core set the principal investigator for a later term, but not a past one", () => {
    const plannedTerms = [...base.plannedTerms, { id: "t27s", code: "27S", sortKey: 6 }];
    const { container } = mount({ canEditFinance: true, plannedTerms });
    click(container.querySelector(CHANGE_PI)!);
    click(document.querySelector('[role="dialog"] [aria-label="Term"]')!);
    const terms = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(terms.map((t) => t.textContent)).toEqual(["27W", "27S"]);
    click(terms[1]!);
    expect(document.querySelector('input[name="termId"][value="t27s"]')).not.toBeNull();
  });

  it("shows everyone the partner and principal investigator, with a dash when there is none", () => {
    const { container } = mount({ pisByTerm: { t27w: null } });
    expect(text(container)).toContain("Partner—");
    expect(text(container)).toContain("Principal investigator—");
  });

  it("keeps the partner and principal investigator out of For Core", () => {
    const { container } = mount({ canEditFinance: true, canManagePartners: true, project: { ...base.project, partners: [partner] } });
    const forCore = [...container.querySelectorAll("section")].find((s) => s.textContent!.startsWith("For Core"))!;
    expect(forCore.textContent).not.toMatch(/Partner|Principal investigator/);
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

  it("shows the partner, its contact and a partner-view link to members", () => {
    const { container } = mount({ project: { ...base.project, partners: [partner] } });
    expect(text(container)).toContain("Green Mountain Parks");
    expect(text(container)).toContain("Partner contactMary Jackson");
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

  it("shows when each thing on the schedule is, with buttons only on the next meeting", () => {
    const { container } = mount({ schedule });
    expect(rows(container, "Schedule")).toEqual([
      "JAN7Team meetingThursdays, 4:00 PM, Sudikoff 006Join videoOpen notes",
      "JAN11Partner meetingMon, Jan 11, 2:00 PM",
      "JAN13Next sprint startsEvery Wednesday",
    ]);
  });

  it("keeps the sprint day the same in every time zone", () => {
    zone.current = "America/Los_Angeles";
    const { container } = mount({ schedule });
    zone.current = "UTC";
    expect(rows(container, "Schedule")[2]).toBe("JAN13Next sprint startsEvery Wednesday");
    expect(rows(container, "Schedule")[0]).toContain("Thursdays, 8:00 AM");
  });

  it("shows an empty schedule to the team and leaves it out for everyone else", () => {
    expect(text(mount({ canEdit: true }).container)).toContain("Nothing scheduled.");
    expect(text(mount().container)).not.toContain("Schedule");
  });

  it("lists what's new, or says there is nothing", () => {
    expect(text(mount().container)).toContain("Nothing new in the last 30 days.");
    const ada = { id: "u1", name: "Ada Lovelace", photoUrl: null };
    const { container } = mount({
      whatsNew: [
        { key: "d1", title: "Trail map", detail: "Ada Lovelace added a document", at: new Date().toISOString(), href: "/documents/d1", person: ada },
        { key: "j", title: "2 people joined the team", detail: "Ada, Alan", at: new Date().toISOString(), href: null, person: null },
      ],
    });
    expect(rows(container, "What's new")[0]).toContain("Trail mapAda Lovelace added a document");
    expect(rows(container, "What's new")[1]).toContain("2 people joined the team");
    expect(container.querySelector('a[href="/documents/d1"]')).not.toBeNull();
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
    expect(text(container)).toContain("Partner contactsMary JacksonKay MillsLead");
    expect(container.querySelector('a[href="mailto:kay@example.org"]')).not.toBeNull();
  });

  it("lists the project's details, leaving out what isn't set", () => {
    const { container } = mount({ project: { ...base.project, githubTeamSlug: "atlas", teamGroupEmail: "atlas@example.org" } });
    expect(text(container)).toContain("Term2 of 2");
    expect(text(container)).toContain("GitHub teamatlas");
    expect(text(container)).not.toContain("Calendar");
    expect(container.querySelector('a[href="mailto:atlas@example.org"]')).not.toBeNull();
  });

  it("shows the challenge to the team and Core only", () => {
    const domainScopeGrid = [{ domainId: "d1", domainName: "Developer", termId: "t27w", termCode: "27W", scope: "Ship offline maps" }];
    expect(text(mount({ domainScopeGrid }).container)).not.toContain("Challenge");
    expect(text(mount({ domainScopeGrid, canEdit: true }).container)).toContain("Challenge");
  });

  it("lets Core manage partners, linked or not, and nobody else", () => {
    expect(mount().container.querySelector('[aria-label="Manage partners"]')).toBeNull();
    const { container } = mount({ canEditFinance: true, canManagePartners: true });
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
