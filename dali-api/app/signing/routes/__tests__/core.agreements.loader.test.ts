import { describe, it, expect, beforeEach, vi } from "vitest";

const db = vi.hoisted(() => ({ signingDocument: { findUnique: vi.fn() } }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), isCore: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/core/coreNav", () => ({ coreHandle: () => ({}) }));
vi.mock("~/collab/legacy/pm-to-blocknote", () => ({ ensureBlocks: vi.fn() }));
vi.mock("~/signing/lib/activate.server", () => ({ activateVersion: vi.fn(), publishVersion: vi.fn() }));
vi.mock("~/signing/lib/document.server", () => ({}));
vi.mock("~/signing/lib/roster.server", () => ({ computeRoster: vi.fn(), makeAudienceRosterCache: vi.fn() }));
vi.mock("~/signing/components/SigningDocumentDetail", () => ({ SigningDocumentDetail: () => null }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/collab/roomName", () => ({ signingDraftName: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { loader } from "../core.agreements.$id";

const STOP = new Error("stop after the query");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core1" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
  db.signingDocument.findUnique.mockRejectedValue(STOP);
});

describe("agreement detail loader", () => {
  it("is not found for an agreement that does not exist", async () => {
    db.signingDocument.findUnique.mockResolvedValue(null);
    await expect(
      loader({
        request: new Request("http://localhost/documents/agreement/gone"),
        params: { id: "gone" },
        context: {},
      } as never),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("loads each version's author as a name only, not the whole user record", async () => {
    await expect(
      loader({
        request: new Request("http://localhost/documents/agreement/d1"),
        params: { id: "d1" },
        context: {},
      } as never),
    ).rejects.toBe(STOP);
    const args = db.signingDocument.findUnique.mock.calls[0][0];
    expect(args.include.versions.include.createdBy).toEqual({ select: { firstName: true, lastName: true } });
  });
});
