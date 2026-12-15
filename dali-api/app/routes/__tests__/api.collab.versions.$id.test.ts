import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { collabDocumentVersion: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: vi.fn(), hydrateAuthors: vi.fn() }));
vi.mock("~/collab/server", () => ({ getCollabServer: vi.fn() }));
vi.mock("~/collab/versions.server", () => ({ restoreCollabVersion: vi.fn(), nameCollabVersion: vi.fn() }));
vi.mock("~/collab/read", () => ({ stateToBlocks: vi.fn() }));
vi.mock("~/collab/blocknote-server", () => ({ blocksToHtml: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import { getCollabServer } from "~/collab/server";
import { nameCollabVersion, restoreCollabVersion } from "~/collab/versions.server";
import { action } from "~/routes/api.collab.versions.$id";

const findVersion = vi.mocked(prisma.collabDocumentVersion.findUnique);

const run = (body: unknown) =>
  action({
    request: new Request("http://localhost/api/collab/versions/v1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: { id: "v1" },
    context: {},
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: false });
  vi.mocked(getCollabServer).mockReturnValue({} as never);
  findVersion.mockResolvedValue({ id: "v1", name: "doc:p1:body" } as never);
});

describe("POST /api/collab/versions/:id restore", () => {
  it("restores through the owner as the caller, with the request", async () => {
    const res = await run({ intent: "restore" });

    expect(res.status).toBe(200);
    expect(restoreCollabVersion).toHaveBeenCalledWith({
      server: {},
      documentName: "doc:p1:body",
      versionId: "v1",
      actorId: "u1",
      request: expect.any(Request),
    });
  });

  it("restores nothing when the collab server is down", async () => {
    vi.mocked(getCollabServer).mockReturnValue(null as never);
    expect((await run({ intent: "restore" })).status).toBe(503);
    expect(restoreCollabVersion).not.toHaveBeenCalled();
  });

  it("restores nothing when the caller cannot access the document", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: false, readOnly: false });
    expect((await run({ intent: "restore" })).status).toBe(403);
    expect(restoreCollabVersion).not.toHaveBeenCalled();
  });

  it("names a version through the owner as the caller", async () => {
    expect((await run({ intent: "name", label: " Final " })).status).toBe(200);
    expect(nameCollabVersion).toHaveBeenCalledWith({
      versionId: "v1",
      documentName: "doc:p1:body",
      label: "Final",
      actor: { kind: "member", userId: "u1" },
      request: expect.any(Request),
    });
  });

  it("clears the label on an empty name", async () => {
    await run({ intent: "name", label: "  " });
    expect(nameCollabVersion).toHaveBeenCalledWith(expect.objectContaining({ label: null }));
  });
});

describe("POST /api/collab/versions/:id read-only callers", () => {
  beforeEach(() => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: true });
  });

  it("rejects restore without touching the document", async () => {
    expect((await run({ intent: "restore" })).status).toBe(403);
    expect(restoreCollabVersion).not.toHaveBeenCalled();
  });

  it("rejects naming a version", async () => {
    expect((await run({ intent: "name", label: "Final" })).status).toBe(403);
    expect(nameCollabVersion).not.toHaveBeenCalled();
  });
});
