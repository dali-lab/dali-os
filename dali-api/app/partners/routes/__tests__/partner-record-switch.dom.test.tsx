// @vitest-environment jsdom
import { act, useState } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/events/emit.server", () => ({ withEvents: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/lib/core-members.server", () => ({}));
vi.mock("~/forms/lib/answer-rows.server", () => ({ formAnswerRows: vi.fn() }));
vi.mock("~/collab/legacy/pm-to-blocknote", () => ({ ensureBlocks: (v: unknown) => v }));
vi.mock("~/partners/lib/referrals.server", () => ({}));
vi.mock("~/partners/lib/referral-status.server", () => ({}));
vi.mock("~/partners/lib/org-detail.server", () => ({ loadPartnerOrgDetail: vi.fn() }));
vi.mock("~/partners/lib/org-actions.server", () => ({ runPartnerOrgAction: vi.fn() }));
vi.mock("~/partners/lib/partner-application-intent.server", () => ({ runPartnerApplicationIntent: vi.fn() }));
vi.mock("~/partners/lib/partner-email.server", () => ({}));
vi.mock("~/partners/lib/partner-contract.server", () => ({}));
vi.mock("~/partners/lib/partner-activity.server", () => ({}));
vi.mock("~/partners/lib/partner-activity-page.server", () => ({}));
vi.mock("~/partners/lib/partner-contact-records.server", () => ({}));
vi.mock("~/partners/components/application/ContractPanel", () => ({ ContractPanel: () => null }));
// Like the real editor, it reads its content once, when it mounts.
vi.mock("~/components/doc", () => ({
  DocEditor: ({ initialContent }: { initialContent: unknown }) => {
    const [content] = useState(initialContent);
    return <p data-doc>{JSON.stringify(content)}</p>;
  },
}));

import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import Application from "../core.partners.applications.$id";
import Contact from "../core.partners.contacts.$contactId";
import Organization from "../core.partners.orgs.$orgId";
import Referral from "../core.partners.referrals.$id";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const fetchMock = vi.fn(async (_url: string, _init?: unknown) => Response.json({ ok: true }));
beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

let router: ReturnType<typeof createMemoryRouter>;
async function open(Page: unknown, record: (id: string) => object, search = "") {
  const action = () => ({ error: "That's refused." });
  router = createMemoryRouter([{ path: "/:id", Component: Page as never, action, loader: ({ params }) => record(params.id!) }], { initialEntries: [`/a${search}`] });
  renderDom(
    <ToastProvider><DialogProvider><PageBarSlotProvider>
      <OverflowMenu />
      <RouterProvider router={router} />
    </PageBarSlotProvider></DialogProvider></ToastProvider>,
  );
  await settle();
}
const goToB = (search = "") => act(async () => void (await router.navigate(`/b${search}`)));
const press = (label: string) => act(async () => getButton(document.body, label).click());
const TYPED = "Hood's budget is too small for us";
const typedIsGone = () => {
  expect(document.body.textContent).not.toContain(TYPED);
  expect([...document.querySelectorAll<HTMLInputElement>("input, textarea")].map((f) => f.value)).not.toContain(TYPED);
};

const blocks = (text: string) => [{ type: "paragraph", content: [{ type: "text", text }] }];
let scope = blocks("Old scope");
const application = (id: string) => ({
  application: {
    id, title: `Application ${id}`, iconEmoji: null, stage: "Deciding", resultingProjectId: null, continuesProject: null, piUserId: null, source: "Form",
    summary: `Summary ${id}`, applicant: { id: "c1", name: "Ada", email: "ada@example.com" }, partner: null, nextStep: `Step ${id}`, nextStepDueAt: null,
    holdUntil: null, targetTerms: [], fundingType: null, feeCents: null, legalEntityName: `Entity ${id}`, legalEntityAddress: null, paymentSchedule: null,
    domains: [{ id: "d1", domainId: "eng", domainName: "Engineering", expectedMembers: 2, expectedChallenges: scope }],
    evalRubric: null, interviewRating: null, meetings: [], meetingRequests: [], sowState: "Draft", contractBindingId: null,
  },
  formAnswers: [], availableDomains: [], terms: [], canEdit: true, collabToken: null, userName: "", coreMembers: [], activities: [], actorNames: {},
  emailThreads: [], contract: {}, contractDocuments: [],
});
const activity = { activities: [], activitiesNextCursor: null, actorNames: {}, canEdit: true };
const org = (id: string) => ({
  org: { id, name: `Org ${id}`, type: null, tags: [], applications: [], memberships: [], invoices: [] },
  status: "Prospect", pendingInvites: [], linkableProjects: [], otherOrgs: [], allContacts: [], chartStrings: [], canDeleteOrg: false, ...activity,
});
const contact = (id: string) => ({
  contact: { id, name: `Contact ${id}`, email: `${id}@example.com`, title: null, phone: null, affiliation: null, linkedinUrl: null, preferredChannel: null, notes: null, memberships: [] },
  applications: [], meetings: [], threads: [], ...activity,
});
const referral = (id: string) => ({
  referral: {
    id, partnerName: `Partner ${id}`, tier: "Warm", status: "New", createdAt: "2026-11-01T00:00:00Z", reachedOutAt: null, reachedOutBy: null, coreNotes: `Notes ${id}`,
    partnerApplicationId: null, referredBy: { firstName: "Grace", lastName: "Hopper", daliEmail: null },
  },
  applications: [],
});

describe("going from one application to the next", () => {
  it("closes an open Reject form and forgets its reason", async () => {
    await open(Application, application);
    await press("Reject");
    typeInto(document.querySelector("textarea")!, TYPED);
    await goToB();
    expect(document.body.textContent).toContain("Application b");
    expect(document.querySelector("textarea")).toBeNull();
    await press("Reject");
    typedIsGone();
  });

  it("closes an open information request and forgets what it asked", async () => {
    await open(Application, application);
    const requestInfo = async () => {
      await act(async () => document.querySelector<HTMLElement>('button[aria-label="More actions"]')!.click());
      await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.includes("Request more info"))!.click());
      await settle();
    };
    await requestInfo();
    typeInto(document.querySelector("textarea")!, TYPED);
    await goToB();
    expect(document.querySelector("textarea")).toBeNull();
    await requestInfo();
    typedIsGone();
  });

  it("shows the next one's saved details, and saves nothing to it", async () => {
    await open(Application, application, "?tab=details");
    const field = (label: string) => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    typeInto(field("Next step"), TYPED);
    typeInto(field("Internal summary"), TYPED);
    await goToB("?tab=details");
    expect(field("Next step").value).toBe("Step b");
    expect(field("Internal summary").value).toBe("Summary b");
    expect(field("Legal entity name").value).toBe("Entity b");
    typedIsGone();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/b"))).toEqual([]);
  });
});

it("shows a domain's new scope as soon as it reloads", async () => {
  scope = blocks("Old scope");
  await open(Application, application, "?tab=details");
  expect(document.querySelector("[data-doc]")!.textContent).toContain("Old scope");
  scope = blocks("New scope");
  await act(async () => void (await router.revalidate()));
  expect(document.querySelector("[data-doc]")!.textContent).toContain("New scope");
});

it.each([
  ["organization", Organization, org],
  ["contact", Contact, contact],
])("forgets a note typed on one %s when the next one opens", async (_name, Page, record) => {
  await open(Page, record);
  await press("Add note");
  typeInto(document.querySelector("textarea")!, TYPED);
  await goToB();
  expect(document.querySelector("textarea")).toBeNull();
  await press("Add note");
  typedIsGone();
});

it("shows the next referral's own notes", async () => {
  await open(Referral, referral);
  typeInto(document.querySelector("textarea")!, TYPED);
  await goToB();
  expect(document.querySelector("textarea")!.value).toBe("Notes b");
});

it.each([
  ["organization", Organization, org, "?tab=settings"],
  ["contact", Contact, contact, "?tab=details"],
])("keeps an %s's details open with what was typed when the save is refused", async (_name, Page, record, search) => {
  await open(Page, record, search);
  await press("Edit");
  const name = () => document.querySelector<HTMLInputElement>('input[name="name"]');
  typeInto(name()!, "New name");
  await press("Save");
  await settle();
  expect(document.body.textContent).toContain("That's refused.");
  expect(name()?.value).toBe("New name");
});
