import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: { signingDocument: { update: vi.fn() } } as Record<string, unknown>,
  requireAuth: vi.fn(),
  isCore: vi.fn(),
  emit: vi.fn(),
  rescindBinding: vi.fn(),
}));

h.prisma.$transaction = (fn: (tx: unknown) => unknown) => fn(h.prisma);
vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: h.emit,
}));
vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: () => new Response(null, { status: 302 }) }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), isCore: h.isCore, currentTerm: vi.fn() }));
vi.mock("~/core/coreNav", () => ({ coreHandle: () => ({}) }));
vi.mock("~/collab/legacy/pm-to-blocknote", () => ({ ensureBlocks: vi.fn() }));
vi.mock("~/signing/lib/activate.server", () => ({ activateVersion: vi.fn() }));
vi.mock("~/signing/lib/rescind.server", () => ({ rescindBinding: h.rescindBinding }));
vi.mock("~/signing/lib/audiences", () => ({ AUDIENCE_RESOLVERS: {} }));
vi.mock("~/signing/lib/roster.server", () => ({ computeRoster: vi.fn() }));
vi.mock("~/signing/components/SigningDocumentDetail", () => ({ SigningDocumentDetail: () => null }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/collab/roomName", () => ({ signingDraftName: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));

import { action } from "~/signing/routes/core.agreements.$id";

function run(fields: Record<string, string>, search = "") {
  const body = new URLSearchParams({ intent: "update", ...fields });
  const request = new Request(`http://x/documents/agreement/doc-1${search}`, { method: "POST", body });
  return action({ request, params: { id: "doc-1" } } as never);
}

const update = (h.prisma.signingDocument as { update: ReturnType<typeof vi.fn> }).update;

beforeEach(() => {
  vi.clearAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  h.isCore.mockResolvedValue(true);
  update.mockResolvedValue({});
});

describe("agreement update: partner contract template type", () => {
  it("marks the agreement as a partner contract template", async () => {
    await run({ kind: "PartnerContract" });
    expect(update).toHaveBeenCalledWith({
      where: { id: "doc-1" },
      data: { kind: "PartnerContract" },
    });
    expect(h.emit).toHaveBeenCalledExactlyOnceWith(
      h.prisma,
      expect.objectContaining({
        type: "signing.document.configured",
        entityId: "doc-1",
        actor: { kind: "member", userId: "u1" },
        data: { fields: ["kind"] },
        auditMetadata: { kind: "PartnerContract" },
      }),
    );
  });

  it("clears the kind when set back to General", async () => {
    await run({ kind: "General" });
    expect(update).toHaveBeenCalledWith({
      where: { id: "doc-1" },
      data: { kind: null },
    });
  });

  it("ignores unknown kind values", async () => {
    const res = await run({ kind: "Bogus" });
    expect(update).not.toHaveBeenCalled();
    expect(h.emit).not.toHaveBeenCalled();
    expect(res).toEqual({ error: "No valid changes to save." });
  });

  it("rejects non-Core users without writing", async () => {
    h.isCore.mockResolvedValue(false);
    const res = (await run({ kind: "PartnerContract" })) as Response;
    expect(res.status).toBe(302);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("where a save lands", () => {
  it.each([
    ["?view=settings", { kind: "PartnerContract" }],
    ["?view=signatures", { intent: "rescind", bindingId: "b1" }],
  ])("stays on %s", async (search, fields) => {
    h.rescindBinding.mockResolvedValue({ ok: true });
    const res = (await run(fields as Record<string, string>, search)) as Response;
    expect(res.headers.get("Location")).toBe(`/documents/agreement/doc-1${search}`);
  });
});

describe("agreement rescind", () => {
  const fields = { intent: "rescind", bindingId: "b1", note: "Typo" };

  it("rescinds the binding as the signed-in Core member", async () => {
    h.rescindBinding.mockResolvedValue({ ok: true, notified: 2 });
    const res = (await run(fields)) as Response;
    expect(h.rescindBinding).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: "doc-1", bindingId: "b1", note: "Typo", userId: "u1" }),
    );
    expect(res.headers.get("Location")).toBe("/documents/agreement/doc-1");
  });

  it("returns the reason it was refused", async () => {
    h.rescindBinding.mockResolvedValue({ error: "This agreement was already rescinded." });
    expect(await run(fields)).toEqual({ error: "This agreement was already rescinded." });
  });

  it("rejects non-Core users", async () => {
    h.isCore.mockResolvedValue(false);
    await run(fields);
    expect(h.rescindBinding).not.toHaveBeenCalled();
  });
});

describe("agreement archive", () => {
  it("goes back to the agreements in Core's Drive", async () => {
    h.prisma.signingDocument = { update, findUnique: vi.fn().mockResolvedValue({ id: "doc-1", name: "Lab agreement", archivedAt: null }) };
    const res = (await run({ intent: "archive" })) as Response;
    expect(res.headers.get("Location")).toBe("/drive?scope=core&type=agreement");
  });
});
