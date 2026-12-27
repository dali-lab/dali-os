import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-finance.server", () => ({ setSowState: vi.fn(), sowApprovalStatus: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn(async () => "tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn(async () => null) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (u: string | null) => (u ? `resolved:${u}` : null)) }));
vi.mock("~/forms/lib/answer-rows.server", () => ({ formAnswerRows: vi.fn(async () => []) }));
vi.mock("~/partners/lib/partner-meetings.server", () => ({
  listPartnerApplicationMeetings: vi.fn(async () => ({ upcoming: [], past: [] })),
  listPartnerMeetingRequests: vi.fn(async () => ({ pending: [], declined: [] })),
}));
vi.mock("~/partners/lib/partner-contract.server", () => ({
  partnerContractStatus: vi.fn(async () => ({ state: "NotSent" })),
}));
vi.mock("~/partners/lib/partner-emails.server", () => ({ listPartnerVisibleEmails: vi.fn(async () => []) }));

import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { sowApprovalStatus } from "~/partners/lib/partner-finance.server";
import { listPartnerVisibleEmails } from "~/partners/lib/partner-emails.server";
import { listPartnerApplicationMeetings } from "~/partners/lib/partner-meetings.server";
import { loader } from "~/partners/routes/partner.applications.$id";

const db = prisma as unknown as Record<string, any>;

const APP = {
  id: "app-1",
  title: "Pitch",
  iconEmoji: "🧪",
  stage: "New",
  createdAt: new Date("2026-11-01T12:00:00Z"),
  resultingProjectId: null,
  sowState: "Draft",
  applicantContact: { id: "c1", name: "Pat Example" },
  pi: { firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@dali.example", photoUrl: "ada.png" },
  targetTerms: [],
  domains: [],
  formSubmission: null,
};

function run() {
  return loader({ request: new Request("http://x/partner/applications/app-1"), params: { id: "app-1" }, context: {} } as any) as Promise<any>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePartnerAccount).mockResolvedValue({
    contact: { id: "c1" },
    memberships: [{ orgId: "org-1" }],
    auth: { user: { sub: "u1", firstName: "Pat", lastName: "Example", email: "pat@example.edu" } },
  } as never);
  db.partnerApplication.findFirst.mockResolvedValue({ ...APP });
  db.partnerActivity.findFirst.mockResolvedValue(null);
  vi.mocked(sowApprovalStatus).mockResolvedValue({ approvedAt: null, approvedByName: null, editedSinceApproval: false });
});

describe("partner application loader", () => {
  it("404s when the application is outside the viewer's scope", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    await expect(run()).rejects.toMatchObject({ status: 404 });
  });

  it("scopes the lookup by contact and org", async () => {
    await run();
    const where = JSON.stringify(db.partnerApplication.findFirst.mock.calls[0][0].where);
    expect(where).toContain("c1");
    expect(where).toContain("org-1");
  });

  it("hides the statement of work while it is a draft", async () => {
    const data = await run();
    expect(data.approval).toBeNull();
    expect(data.session).toBeNull();
    expect(sowApprovalStatus).not.toHaveBeenCalled();
  });

  it("loads approval and the editor session once the statement of work is shared", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ ...APP, sowState: "Shared" });
    const data = await run();
    expect(data.approval).toEqual({ approvedAt: null, approvedByName: null, editedSinceApproval: false });
    expect(data.session).toMatchObject({ collabToken: "tok", currentUserId: "u1", userName: "Pat Example" });
  });

  it("allows editing details only in Backlog or New", async () => {
    expect((await run()).canEditDetails).toBe(true);
    db.partnerApplication.findFirst.mockResolvedValue({ ...APP, stage: "Interview" });
    expect((await run()).canEditDetails).toBe(false);
  });

  it("marks meetings as available only in New, Interview and Deciding", async () => {
    for (const [stage, allowed] of [["New", true], ["Interview", true], ["Deciding", true], ["Accepted", false], ["Rejected", false]] as const) {
      db.partnerApplication.findFirst.mockResolvedValue({ ...APP, stage });
      expect((await run()).meetingStage).toBe(allowed);
    }
  });

  it("leaves editing to the submitter when a teammate views the application", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ ...APP, applicantContact: { id: "c2", name: "Sam Second" } });
    const data = await run();
    expect(data).toMatchObject({ isApplicant: false, canEditDetails: false, meetingStage: true });
    expect(data.application.submittedBy).toBe("Sam Second");
  });

  it("marks the submitter as the applicant", async () => {
    expect((await run()).isApplicant).toBe(true);
  });

  it("returns the PI as the DALI contact and the submitter's name", async () => {
    const data = await run();
    expect(data.daliContact).toEqual({ name: "Ada Lovelace", email: "ada@dali.example", photoUrl: "resolved:ada.png" });
    expect(data.application.submittedBy).toBe("Pat Example");
  });

  it("flags the viewer as the contract signer when they are the applicant", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({
      ...APP,
      applicantContact: { id: "c1", name: "Pat Example", email: "pat@example.edu", userId: "u1" },
      partnerOrg: null,
    });
    const data = await run();
    expect(data).toMatchObject({ isContractSigner: true, contractSignerName: "Pat Example" });
    expect(data.application).not.toHaveProperty("partnerOrg");
  });

  it("names the org's primary contact as the signer for a teammate", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({
      ...APP,
      applicantContact: { id: "c1", name: "Pat Example", email: "pat@example.edu", userId: "u1" },
      partnerOrg: {
        primaryContactId: "m2",
        memberships: [{ id: "m2", contact: { id: "c2", name: "Sam Second", email: "sam@example.edu", userId: "u2" } }],
      },
    });
    expect(await run()).toMatchObject({ isContractSigner: false, contractSignerName: "Sam Second" });
  });

  it("has no DALI contact without a PI", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ ...APP, pi: null });
    expect((await run()).daliContact).toBeNull();
  });

  it("serializes the partner-visible emails and loads meetings for this application", async () => {
    vi.mocked(listPartnerVisibleEmails).mockResolvedValue([
      { id: "e1", subject: "Hello", body: "Hi", sentAt: new Date("2026-11-02T00:00:00Z"), fromName: "Ada" },
    ]);
    const data = await run();
    expect(listPartnerVisibleEmails).toHaveBeenCalledWith("app-1");
    expect(data.emails).toEqual([{ id: "e1", subject: "Hello", body: "Hi", sentAt: "2026-11-02T00:00:00.000Z", fromName: "Ada" }]);
    expect(listPartnerApplicationMeetings).toHaveBeenCalledWith("app-1");
  });
});
