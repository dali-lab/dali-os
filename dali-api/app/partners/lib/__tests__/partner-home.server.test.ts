import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    partnerApplication: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
    partnerInvoice: { findMany: vi.fn() },
    signingSignature: { findMany: vi.fn() },
  },
}));
vi.mock("~/core/lib/milestones.server", () => ({ listShowOnProjectsMilestones: vi.fn() }));
vi.mock("../partner-contract.server", () => ({ partnerContractStatus: vi.fn() }));
vi.mock("../partner-finance.server", () => ({ sowApprovalStatus: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { listShowOnProjectsMilestones } from "~/core/lib/milestones.server";
import { partnerContractStatus } from "../partner-contract.server";
import { sowApprovalStatus } from "../partner-finance.server";
import {
  listPartnerAgreements,
  listPartnerInvoices,
  listVisibleApplications,
  loadHomeProjects,
  loadPartnerDocuments,
  waitingOnApplications,
  type HomeApplication,
} from "../partner-home.server";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

const db = prisma as any;
const now = new Date("2026-10-20T16:00:00Z");

function app(over: Partial<HomeApplication> = {}): HomeApplication {
  return {
    id: "a1",
    title: "Atlas",
    iconEmoji: null,
    stage: "Accepted",
    sowState: "Draft",
    createdAt: "2026-10-01T00:00:00.000Z",
    resultingProjectId: null,
    submittedBy: "Ada Lovelace",
    termCodes: [],
    nextMeetingAt: null,
    isApplicant: true,
    isSigner: true,
    signerName: "Ada Lovelace",
    hasContract: false,
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("listVisibleApplications", () => {
  it("scopes by the visibility rule and maps rows for the page", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      {
        id: "a1",
        title: "Atlas",
        iconEmoji: "🚀",
        stage: "Interview",
        sowState: "Draft",
        createdAt: new Date("2026-10-01T12:00:00Z"),
        resultingProjectId: null,
        contractBindingId: "b1",
        applicantContact: { id: "c2", name: "Sam Second", email: "sam@example.edu", userId: "u2" },
        partnerOrg: {
          primaryContactId: "m1",
          memberships: [{ id: "m1", contact: { id: "c1", name: "Ada Lovelace", email: "ada@example.edu", userId: "u1" } }],
        },
        targetTerms: [
          { term: { code: "27S", sortKey: 20272 } },
          { term: { code: "27W", sortKey: 20271 } },
        ],
        meetings: [{ scheduledAt: new Date("2026-10-25T18:00:00Z") }],
      },
    ]);
    const rows = await listVisibleApplications({ contactId: "c1", orgIds: ["o1"] }, now);
    expect(db.partnerApplication.findMany.mock.calls[0][0].where).toEqual({
      OR: [
        { applicantContactId: "c1" },
        { partnerOrgId: { in: ["o1"] } },
        { applicantContact: { memberships: { some: { orgId: { in: ["o1"] }, endedAt: null } } } },
      ],
    });
    expect(db.partnerApplication.findMany.mock.calls[0][0].select.meetings.where.scheduledAt).toEqual({ gte: now });
    expect(rows).toEqual([
      {
        id: "a1",
        title: "Atlas",
        iconEmoji: "🚀",
        stage: "Interview",
        sowState: "Draft",
        createdAt: "2026-10-01T12:00:00.000Z",
        resultingProjectId: null,
        submittedBy: "Sam Second",
        termCodes: ["27W", "27S"],
        nextMeetingAt: "2026-10-25T18:00:00.000Z",
        isApplicant: false,
        isSigner: true,
        signerName: "Ada Lovelace",
        hasContract: true,
      },
    ]);
  });

  it("makes the applicant the signer when the org has no active primary contact", async () => {
    const base = {
      id: "a1", title: "Atlas", iconEmoji: null, stage: "New", sowState: "Draft",
      createdAt: new Date("2026-10-01T12:00:00Z"), resultingProjectId: null, contractBindingId: "b1",
      applicantContact: { id: "c2", name: "Sam Second", email: "sam@example.edu", userId: "u2" },
      targetTerms: [], meetings: [],
    };
    db.partnerApplication.findMany.mockResolvedValue([
      { ...base, partnerOrg: { primaryContactId: "m1", memberships: [] } },
    ]);
    const [row] = await listVisibleApplications({ contactId: "c2", orgIds: ["o1"] }, now);
    expect(row).toMatchObject({ isSigner: true, signerName: "Sam Second" });
    const [other] = await listVisibleApplications({ contactId: "c1", orgIds: ["o1"] }, now);
    expect(other).toMatchObject({ isSigner: false, signerName: "Sam Second" });
  });

  it("limits a pitcher with no org to their own applications", async () => {
    db.partnerApplication.findMany.mockResolvedValue([]);
    await listVisibleApplications({ contactId: "c1", orgIds: [] }, now);
    expect(db.partnerApplication.findMany.mock.calls[0][0].where).toEqual({ OR: [{ applicantContactId: "c1" }] });
  });
});

describe("loadHomeProjects", () => {
  const term = {
    id: "t1",
    code: "26F",
    sortKey: 20264,
    startDate: new Date(Date.UTC(2026, 8, 14)),
    endDate: new Date(Date.UTC(2026, 10, 25)),
  };

  it("returns nothing without an org", async () => {
    expect(await loadHomeProjects([], now)).toEqual({ cards: [], waiting: [] });
    expect(db.project.findMany).not.toHaveBeenCalled();
  });

  it("scopes to the viewer's orgs and leaves out archived projects", async () => {
    db.project.findMany.mockResolvedValue([]);
    await loadHomeProjects(["o1"], now);
    expect(db.project.findMany.mock.calls[0][0].where).toEqual({
      partners: { some: { partnerOrgId: { in: ["o1"] } } },
      status: { not: "Archived" },
    });
  });

  it("shows the term, week and next milestone for a live project", async () => {
    db.project.findMany.mockResolvedValue([
      {
        id: "p1",
        name: "Atlas",
        iconEmoji: "🚀",
        partners: [{ id: "pp1", endedAt: null, surveySentAt: null, surveySubmissionId: null }],
        projectTerms: [{ term }],
      },
    ]);
    vi.mocked(listShowOnProjectsMilestones).mockResolvedValue([
      { id: "m1", week: 4, kind: "Demo", title: "Kickoff", notes: null, startsOn: new Date(Date.UTC(2026, 8, 28)), endsOn: new Date(Date.UTC(2026, 9, 4)) },
      { id: "m2", week: 8, kind: "Demo", title: "Midterm demos", notes: null, startsOn: new Date(Date.UTC(2026, 10, 2)), endsOn: new Date(Date.UTC(2026, 10, 8)) },
    ] as never);
    const { cards, waiting } = await loadHomeProjects(["o1"], now);
    expect(waiting).toEqual([]);
    expect(cards).toEqual([
      {
        id: "p1",
        name: "Atlas",
        iconEmoji: "🚀",
        ended: false,
        contextLine: "Fall 2026 · Week 6 of 10",
        nextLine: "Next: Midterm demos on Nov 2",
      },
    ]);
    expect(listShowOnProjectsMilestones).toHaveBeenCalledWith("t1", "p1");
  });

  it("has no context or next line when no term is running", async () => {
    db.project.findMany.mockResolvedValue([
      { id: "p1", name: "Atlas", iconEmoji: null, partners: [{ id: "pp1", endedAt: null, surveySentAt: null, surveySubmissionId: null }], projectTerms: [] },
    ]);
    const { cards } = await loadHomeProjects(["o1"], now);
    expect(cards[0]).toMatchObject({ ended: false, contextLine: null, nextLine: null });
    expect(listShowOnProjectsMilestones).not.toHaveBeenCalled();
  });

  it("marks an ended project as wrapped up and points at its Drive", async () => {
    db.project.findMany.mockResolvedValue([
      {
        id: "p1",
        name: "Atlas",
        iconEmoji: null,
        partners: [{ id: "pp1", endedAt: new Date("2026-09-01T15:00:00Z"), surveySentAt: null, surveySubmissionId: null }],
        projectTerms: [
          { term: { ...term, id: "t0", code: "26S", sortKey: 20262 } },
          { term },
        ],
      },
    ]);
    const { cards } = await loadHomeProjects(["o1"], now);
    expect(cards).toEqual([
      {
        id: "p1",
        name: "Atlas",
        iconEmoji: null,
        ended: true,
        contextLine: "Spring 2026 to Fall 2026 · ended Sep 1",
        nextLine: "Final build and handoff notes are in the project's Drive.",
      },
    ]);
    expect(listShowOnProjectsMilestones).not.toHaveBeenCalled();
  });

  it("treats a partnership ending in the future as still live", async () => {
    db.project.findMany.mockResolvedValue([
      { id: "p1", name: "Atlas", iconEmoji: null, partners: [{ id: "pp1", endedAt: new Date("2026-12-01T00:00:00Z"), surveySentAt: null, surveySubmissionId: null }], projectTerms: [] },
    ]);
    expect((await loadHomeProjects(["o1"], now)).cards[0]!.ended).toBe(false);
  });

  it("lists a survey that was sent and not yet answered, and not an answered one", async () => {
    db.project.findMany.mockResolvedValue([
      { id: "p1", name: "Atlas", iconEmoji: null, partners: [{ id: "pp1", endedAt: new Date("2026-09-01"), surveySentAt: new Date("2026-09-02"), surveySubmissionId: null }], projectTerms: [] },
      { id: "p2", name: "Beacon", iconEmoji: null, partners: [{ id: "pp2", endedAt: new Date("2026-09-01"), surveySentAt: new Date("2026-09-02"), surveySubmissionId: "s1" }], projectTerms: [] },
    ]);
    const { waiting } = await loadHomeProjects(["o1"], now);
    expect(waiting).toEqual([
      expect.objectContaining({ key: "survey-pp1", kind: "survey", href: "/partner/survey/pp1", title: "Survey for Atlas" }),
    ]);
  });
});

describe("waitingOnApplications", () => {
  it("asks for review when the statement of work is shared", async () => {
    const items = await waitingOnApplications([app({ sowState: "Shared" })]);
    expect(items).toEqual([
      expect.objectContaining({ key: "sow-a1", kind: "sow", href: "/partner/applications/a1" }),
    ]);
    expect(sowApprovalStatus).not.toHaveBeenCalled();
  });

  it("asks again only when an approved statement of work changed", async () => {
    vi.mocked(sowApprovalStatus).mockResolvedValueOnce({ approvedAt: new Date(), approvedByName: "Ada", editedSinceApproval: true });
    vi.mocked(sowApprovalStatus).mockResolvedValueOnce({ approvedAt: new Date(), approvedByName: "Ada", editedSinceApproval: false });
    const changed = await waitingOnApplications([app({ sowState: "Accepted" })]);
    expect(changed[0]!.detail).toMatch(/changed since approval/i);
    expect(await waitingOnApplications([app({ sowState: "Accepted" })])).toEqual([]);
  });

  it("leaves statement of work approval off a teammate's list", async () => {
    vi.mocked(sowApprovalStatus).mockResolvedValue({ approvedAt: new Date(), approvedByName: "Ada", editedSinceApproval: true });
    const items = await waitingOnApplications([
      app({ id: "s", sowState: "Shared", isApplicant: false }),
      app({ id: "ch", sowState: "Accepted", isApplicant: false }),
    ]);
    expect(items).toEqual([]);
  });

  it("does not list a draft statement of work", async () => {
    expect(await waitingOnApplications([app({ sowState: "Draft" })])).toEqual([]);
  });

  it("lists a contract waiting for the viewer's signature", async () => {
    vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Sent", bindingId: "b1", signedAt: null });
    const items = await waitingOnApplications([app({ hasContract: true })]);
    expect(items).toEqual([
      expect.objectContaining({ key: "contract-a1", kind: "contract", href: "/partner/applications/a1/sign-contract" }),
    ]);
  });

  it("leaves a teammate's contract off the list, since only the signer can sign it", async () => {
    vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Sent", bindingId: "b1", signedAt: null });
    expect(await waitingOnApplications([app({ hasContract: true, isSigner: false })])).toEqual([]);
    expect(partnerContractStatus).not.toHaveBeenCalled();
  });

  it("skips a signed contract", async () => {
    vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Signed", bindingId: "b1", signedAt: "2026-10-01T00:00:00Z" });
    expect(await waitingOnApplications([app({ hasContract: true })])).toEqual([]);
  });
});

describe("listPartnerInvoices", () => {
  it("returns nothing without an org", async () => {
    expect(await listPartnerInvoices([])).toEqual([]);
    expect(db.partnerInvoice.findMany).not.toHaveBeenCalled();
  });

  it("asks only for issued and paid invoices of the viewer's orgs", async () => {
    db.partnerInvoice.findMany.mockResolvedValue([]);
    await listPartnerInvoices(["o1", "o2"]);
    expect(db.partnerInvoice.findMany.mock.calls[0][0].where).toEqual({
      orgId: { in: ["o1", "o2"] },
      status: { in: ["Issued", "Paid"] },
    });
  });

  it("names each invoice's project", async () => {
    db.partnerInvoice.findMany.mockResolvedValue([
      { id: "i1", reference: "INV-1", projectId: "p1", note: "Fall 2026", amountCents: 500000, status: "Issued", issuedAt: new Date("2026-10-01T15:00:00Z"), dueAt: new Date("2026-11-01T15:00:00Z"), paidAt: null },
      { id: "i2", reference: null, projectId: null, note: null, amountCents: 100, status: "Paid", issuedAt: null, dueAt: null, paidAt: new Date("2026-10-05T15:00:00Z") },
    ]);
    db.project.findMany.mockResolvedValue([{ id: "p1", name: "Atlas" }]);
    const rows = await listPartnerInvoices(["o1"]);
    expect(rows.map((r) => [r.id, r.projectName, r.status, r.dueAt, r.paidAt])).toEqual([
      ["i1", "Atlas", "Issued", "2026-11-01T15:00:00.000Z", null],
      ["i2", null, "Paid", null, "2026-10-05T15:00:00.000Z"],
    ]);
    expect(db.project.findMany.mock.calls[0][0].where).toEqual({ id: { in: ["p1"] } });
    expect(JSON.stringify(rows)).not.toContain("Fall 2026");
    expect(db.partnerInvoice.findMany.mock.calls[0][0].select).not.toHaveProperty("note");
  });
});

describe("listPartnerAgreements", () => {
  it("hides draft statements of work and applications with no contract", async () => {
    expect(await listPartnerAgreements([app({ sowState: "Draft" })])).toEqual([]);
  });

  it("labels statements of work by state", async () => {
    vi.mocked(sowApprovalStatus).mockResolvedValueOnce({ approvedAt: new Date(), approvedByName: null, editedSinceApproval: false });
    vi.mocked(sowApprovalStatus).mockResolvedValueOnce({ approvedAt: new Date(), approvedByName: null, editedSinceApproval: true });
    const rows = await listPartnerAgreements([
      app({ id: "s", sowState: "Shared" }),
      app({ id: "ok", sowState: "Accepted" }),
      app({ id: "ch", sowState: "Accepted" }),
    ]);
    expect(rows.map((r) => [r.key, r.statusLabel, r.tone, r.href])).toEqual([
      ["sow-s", "In review", "action", "/partner/applications/s"],
      ["sow-ok", "Approved", "done", "/partner/applications/ok"],
      ["sow-ch", "Changed since approval", "action", "/partner/applications/ch"],
    ]);
  });

  it("names the submitter on a statement of work a teammate is waiting on", async () => {
    vi.mocked(sowApprovalStatus).mockResolvedValueOnce({ approvedAt: new Date(), approvedByName: null, editedSinceApproval: false });
    vi.mocked(sowApprovalStatus).mockResolvedValueOnce({ approvedAt: new Date(), approvedByName: null, editedSinceApproval: true });
    const rows = await listPartnerAgreements([
      app({ id: "s", sowState: "Shared", isApplicant: false, submittedBy: "Sam Second" }),
      app({ id: "ok", sowState: "Accepted", isApplicant: false, submittedBy: "Sam Second" }),
      app({ id: "ch", sowState: "Accepted", isApplicant: false, submittedBy: "Sam Second" }),
    ]);
    expect(rows.map((r) => [r.key, r.statusLabel, r.tone])).toEqual([
      ["sow-s", "Waiting for Sam Second to approve", "action"],
      ["sow-ok", "Approved", "done"],
      ["sow-ch", "Waiting for Sam Second to approve", "action"],
    ]);
  });

  it("links a sent contract to the signing page for its signer only", async () => {
    vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Sent", bindingId: "b1", signedAt: null });
    const rows = await listPartnerAgreements([
      app({ id: "mine", hasContract: true }),
      app({ id: "theirs", hasContract: true, isSigner: false, signerName: "Pat Primary", submittedBy: "Sam Second" }),
    ]);
    expect(rows.map((r) => [r.statusLabel, r.href])).toEqual([
      ["Ready to sign", "/partner/applications/mine/sign-contract"],
      ["Waiting for Pat Primary to sign", null],
    ]);
  });

  it("names who signed and when, with the PDF link", async () => {
    vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Signed", bindingId: "b1", signedAt: "2026-10-05T15:00:00.000Z", pdfUrl: "/api/partner-applications/a1/contract.pdf" });
    db.signingSignature.findMany.mockResolvedValue([{ bindingId: "b1", typedName: "Ada Lovelace", signedAt: new Date("2026-10-05T15:00:00Z") }]);
    const rows = await listPartnerAgreements([app({ hasContract: true })]);
    expect(rows).toEqual([
      expect.objectContaining({ kind: "contract", statusLabel: "Signed by Ada Lovelace on Oct 5", pdfUrl: "/api/partner-applications/a1/contract.pdf", href: null, tone: "done" }),
    ]);
  });
});

describe("loadPartnerDocuments", () => {
  it("sums only issued invoices as due", async () => {
    db.partnerApplication.findMany.mockResolvedValue([]);
    db.partnerInvoice.findMany.mockResolvedValue([
      { id: "i1", reference: null, projectId: null, note: null, amountCents: 1000, status: "Issued", issuedAt: null, dueAt: null, paidAt: null },
      { id: "i2", reference: null, projectId: null, note: null, amountCents: 2500, status: "Issued", issuedAt: null, dueAt: null, paidAt: null },
      { id: "i3", reference: null, projectId: null, note: null, amountCents: 9999, status: "Paid", issuedAt: null, dueAt: null, paidAt: null },
    ]);
    const data = await loadPartnerDocuments({ contactId: "c1", orgIds: ["o1"] });
    expect(data.dueCents).toBe(3500);
    expect(data.invoices).toHaveLength(3);
  });
});
