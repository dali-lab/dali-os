import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-application-update.server", () => ({ updatePartnerApplication: vi.fn() }));
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-finance.server", () => ({ setSowState: vi.fn(), sowApprovalStatus: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { updatePartnerApplication } from "~/partners/lib/partner-application-update.server";
import { setSowState } from "~/partners/lib/partner-finance.server";
import { action } from "~/partners/routes/partner.applications.$id";
import { NOT_APPLICANT_ERROR } from "~/partners/lib/partner-application";

const db = prisma as unknown as Record<string, any>;

function call(intent: string, extra: Record<string, string> = {}) {
  const request = new Request("http://localhost/partner/applications/app-1", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ intent, ...extra }).toString(),
  });
  return action({ request, params: { id: "app-1" }, context: {} } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePartnerAccount).mockResolvedValue({
    contact: { id: "contact-1" },
    memberships: [{ orgId: "org-1" }],
    auth: { user: { sub: "user-77" } },
  } as never);
  db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "Accepted", sowState: "Shared", applicantContactId: "contact-1" });
});

describe("partner sow-accept", () => {
  it("approves as the signed-in partner user", async () => {
    vi.mocked(setSowState).mockResolvedValue({ ok: true });
    expect(await call("sow-accept")).toEqual({ ok: true });
    expect(setSowState).toHaveBeenCalledWith({ applicationId: "app-1", to: "Accepted", actorUserId: "user-77" });
  });

  it("allows approving again after changes", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "Accepted", sowState: "Accepted", applicantContactId: "contact-1" });
    vi.mocked(setSowState).mockResolvedValue({ ok: true });
    expect(await call("sow-accept")).toEqual({ ok: true });
  });

  it("rejects while the statement of work is still a draft", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "New", sowState: "Draft", applicantContactId: "contact-1" });
    expect(await call("sow-accept")).toHaveProperty("error");
    expect(setSowState).not.toHaveBeenCalled();
  });

  it("returns the transition error", async () => {
    vi.mocked(setSowState).mockResolvedValue({ error: "Can't move" });
    expect(await call("sow-accept")).toEqual({ error: "Can't move" });
  });

  it("refuses a teammate who did not submit the application", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "Accepted", sowState: "Shared", applicantContactId: "contact-2" });
    expect(await call("sow-accept")).toEqual({ error: NOT_APPLICANT_ERROR });
    expect(setSowState).not.toHaveBeenCalled();
  });

  it("scopes the lookup to the viewer's applications and 404s otherwise", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    await expect(call("sow-accept")).rejects.toBeInstanceOf(Response);
    expect(setSowState).not.toHaveBeenCalled();
    const where = db.partnerApplication.findFirst.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain("contact-1");
    expect(JSON.stringify(where)).toContain("org-1");
  });
});

describe("partner application title edit", () => {
  it("edits the title in an editable stage", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "New", sowState: "Draft", applicantContactId: "contact-1" });
    expect(await call("title", { title: " New name " })).toEqual({ ok: true });
    expect(updatePartnerApplication).toHaveBeenCalledWith("app-1", { title: "New name" }, { actorUserId: "user-77", request: expect.any(Request) });
  });

  it("refuses once the application is past New", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "Interview", sowState: "Draft", applicantContactId: "contact-1" });
    expect(await call("title", { title: "x" })).toEqual({ error: "This application is no longer editable." });
    expect(updatePartnerApplication).not.toHaveBeenCalled();
  });

  it("refuses a teammate who did not submit the application", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "New", sowState: "Draft", applicantContactId: "contact-2" });
    expect(await call("title", { title: "x" })).toEqual({ error: NOT_APPLICANT_ERROR });
    expect(updatePartnerApplication).not.toHaveBeenCalled();
  });

  it("requires a title", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "New", sowState: "Draft", applicantContactId: "contact-1" });
    expect(await call("title", { title: "  " })).toEqual({ error: "A title is required." });
  });
});
