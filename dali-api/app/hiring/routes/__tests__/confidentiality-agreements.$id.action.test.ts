import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    dALIMember: { findUnique: vi.fn() },
    signingDocument: { findFirst: vi.fn(), update: vi.fn() },
    signingDocumentVersion: { create: vi.fn() },
  },
}));
vi.mock("~/signing/lib/document.server", () => ({
  renameAgreement: vi.fn(),
  saveSigningVersion: vi.fn(),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/roles");
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/collab/legacy/pm-to-blocknote", () => ({ ensureBlocks: (b: unknown) => b }));
vi.mock("~/hiring/components/ConfidentialityAgreementDetail", () => ({ ConfidentialityAgreementDetail: () => null }));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isAdmin, isCore, isDomainLead } from "~/lib/roles";
import { renameAgreement, saveSigningVersion } from "~/signing/lib/document.server";
import { action } from "~/hiring/routes/confidentiality-agreements.$id";

function submit(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return action({
    request: new Request("http://localhost/hiring/confidentiality-agreements/doc-1", { method: "POST", body }),
    params: { id: "doc-1" },
    context: {},
  } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isDomainLead).mockResolvedValue(false);
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(prisma.dALIMember.findUnique).mockResolvedValue({ id: "m1" } as never);
  vi.mocked(renameAgreement).mockResolvedValue({ ok: true });
  vi.mocked(prisma.signingDocument.findFirst).mockResolvedValue({ id: "doc-1", name: "Old name" } as never);
  vi.mocked(saveSigningVersion).mockResolvedValue({ versionId: "v1", updated: false });
});

describe("confidentiality-agreements.$id action", () => {
  it("saves a published single-role version through saveSigningVersion", async () => {
    const body = [{ type: "paragraph", content: "terms" }];
    await submit({ intent: "create-version", body: JSON.stringify(body) });
    expect(saveSigningVersion).toHaveBeenCalledWith({
      documentId: "doc-1",
      body,
      roles: ["member"],
      publishNow: true,
      actorId: "u1",
      request: expect.any(Request),
    });
    expect(logAuditEvent).toHaveBeenCalledWith({
      action: "confidentiality.version.create",
      userId: "u1",
      targetId: "v1",
      metadata: { documentId: "doc-1" },
      request: expect.any(Request),
    });
  });

  it("renames through renameAgreement with the trimmed name", async () => {
    await submit({ intent: "rename", name: "  New name " });
    expect(renameAgreement).toHaveBeenCalledWith({
      documentId: "doc-1",
      name: "New name",
      userId: "u1",
      request: expect.any(Request),
    });
    expect(logAuditEvent).toHaveBeenCalledWith({
      action: "confidentiality.rename",
      userId: "u1",
      targetId: "doc-1",
      metadata: { before: "Old name", after: "New name" },
      request: expect.any(Request),
    });
  });

  it("returns the owner's error for a blank name", async () => {
    vi.mocked(renameAgreement).mockResolvedValue({ error: "Name is required" });
    expect(await submit({ intent: "rename", name: " " })).toEqual({ error: "Name is required" });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("sends someone who isn't a lab member to sign in and writes nothing", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValueOnce(false);
    await submit({ intent: "rename", name: "Whatever" });
    expect(redirectToLogin).toHaveBeenCalled();
    expect(renameAgreement).not.toHaveBeenCalled();
  });

  it("writes nothing for invalid JSON or an unauthorised caller", async () => {
    await submit({ intent: "create-version", body: "{not json" });
    vi.mocked(isCore).mockResolvedValue(false);
    await submit({ intent: "rename", name: "Whatever" });
    expect(saveSigningVersion).not.toHaveBeenCalled();
    expect(renameAgreement).not.toHaveBeenCalled();
  });

  it("refuses to edit an agreement that isn't a hiring agreement", async () => {
    vi.mocked(prisma.signingDocument.findFirst).mockResolvedValue(null);

    const res = (await submit({ intent: "rename", name: "Hijacked" })) as Response;

    expect(prisma.signingDocument.findFirst).toHaveBeenCalledWith({
      where: { id: "doc-1", gateScope: "HiringCycle" },
      select: { id: true, name: true },
    });
    expect(res.headers.get("Location")).toBe("/hiring");
    expect(renameAgreement).not.toHaveBeenCalled();
  });
});
