import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-finance.server", () => ({ setSowState: vi.fn(), sowApprovalStatus: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn(async () => "tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn(async () => null) }));

import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { setSowState, sowApprovalStatus } from "~/partners/lib/partner-finance.server";
import { loader, action } from "~/partners/routes/partner.applications.$id.sow";
import { NOT_APPLICANT_ERROR } from "~/partners/lib/partner-application";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

const db = prisma as unknown as Record<string, any>;

const sowApp = (over: Record<string, unknown> = {}) => ({
  id: "app-1",
  title: "Pitch",
  iconEmoji: null,
  sowState: "Shared",
  applicantContactId: "c1",
  applicantContact: { name: "Pat Example" },
  ...over,
});

const call = (fn: typeof loader | typeof action, init?: RequestInit) =>
  (fn as any)({ request: new Request("http://x/partner/applications/app-1/sow", init), params: { id: "app-1" }, context: {} });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePartnerAccount).mockResolvedValue({
    contact: { id: "c1" },
    memberships: [{ orgId: "org-1" }],
    auth: { user: { sub: "u1", firstName: "Pat", lastName: "Example", email: "pat@example.edu" } },
  } as never);
  db.partnerApplication.findFirst.mockResolvedValue(sowApp());
  db.partnerActivity.findFirst.mockResolvedValue({ createdAt: new Date("2026-11-03T12:00:00Z"), actorUserId: "u9" });
  db.user.findUnique.mockResolvedValue({ firstName: "Ada", lastName: "Lovelace" });
  vi.mocked(sowApprovalStatus).mockResolvedValue({ approvedAt: null, approvedByName: null, editedSinceApproval: false });
});

describe("sow page loader", () => {
  it("404s for an application outside the viewer's scope", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    await expect(call(loader)).rejects.toMatchObject({ status: 404 });
  });

  it("redirects a draft to the application page", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(sowApp({ sowState: "Draft" }));
    await expect(call(loader)).rejects.toMatchObject({ status: 302, headers: expect.anything() });
    try {
      await call(loader);
    } catch (e) {
      expect((e as Response).headers.get("Location")).toBe("/partner/applications/app-1");
    }
  });

  it("describes a shared statement of work with who shared it", async () => {
    const data = await call(loader);
    expect(data.metaLine).toBe("In review · Shared Nov 3 by Ada Lovelace");
    expect(data.session.collabToken).toBe("tok");
    expect(data).toMatchObject({ isApplicant: true, submittedBy: "Pat Example" });
    expect(data.application).not.toHaveProperty("applicantContactId");
  });

  it("marks a teammate as not the applicant", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(sowApp({ applicantContactId: "c2" }));
    expect(await call(loader)).toMatchObject({ isApplicant: false, submittedBy: "Pat Example" });
  });

  it("describes an approved statement of work", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(sowApp({ sowState: "Accepted" }));
    vi.mocked(sowApprovalStatus).mockResolvedValue({
      approvedAt: new Date("2026-11-05T15:00:00Z"),
      approvedByName: "Pat Example",
      editedSinceApproval: false,
    });
    expect((await call(loader)).metaLine).toBe("Approved by Pat Example on Nov 5");
  });

  it("flags changes since approval", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(sowApp({ sowState: "Accepted" }));
    vi.mocked(sowApprovalStatus).mockResolvedValue({
      approvedAt: new Date("2026-11-05T15:00:00Z"),
      approvedByName: "Pat Example",
      editedSinceApproval: true,
    });
    expect((await call(loader)).metaLine).toBe("Changed since approval · Approved by Pat Example on Nov 5");
  });
});

describe("sow page action", () => {
  const post = (intent: string) => ({
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ intent }).toString(),
  });

  it("approves as the partner user", async () => {
    vi.mocked(setSowState).mockResolvedValue({ ok: true });
    expect(await call(action, post("sow-accept"))).toEqual({ ok: true });
    expect(setSowState).toHaveBeenCalledWith({ applicationId: "app-1", to: "Accepted", actorUserId: "u1" });
  });

  it("refuses a teammate who did not submit the application", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(sowApp({ applicantContactId: "c2" }));
    expect(await call(action, post("sow-accept"))).toEqual({ error: NOT_APPLICANT_ERROR });
    expect(setSowState).not.toHaveBeenCalled();
  });

  it("404s outside the viewer's scope", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    await expect(call(action, post("sow-accept"))).rejects.toBeInstanceOf(Response);
    expect(setSowState).not.toHaveBeenCalled();
  });

  it("ignores other intents", async () => {
    expect(await call(action, post("title"))).toHaveProperty("error");
    expect(setSowState).not.toHaveBeenCalled();
  });
});
