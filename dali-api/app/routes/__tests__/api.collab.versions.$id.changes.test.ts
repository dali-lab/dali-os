import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { collabDocumentVersion: { findUnique: vi.fn() } } }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), forbidden: () => Response.json({ error: "Forbidden" }, { status: 403 }) }));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: vi.fn() }));
vi.mock("~/collab/version-changes.server", () => ({ versionChanges: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import { versionChanges } from "~/collab/version-changes.server";
import { loader } from "~/routes/api.collab.versions.$id.changes";

const version = { id: "v1", name: "doc:p1:body" };
const run = (query = "") =>
  loader({ request: new Request(`http://localhost/api/collab/versions/v1/changes${query}`), params: { id: "v1" }, context: {} } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: true });
  vi.mocked(prisma.collabDocumentVersion.findUnique).mockResolvedValue(version as never);
  vi.mocked(versionChanges).mockResolvedValue({ rows: [] });
});

describe("GET /api/collab/versions/:id/changes", () => {
  it.each([["", "previous"], ["?with=previous", "previous"], ["?with=current", "current"]])("compares%s with %s for a viewer", async (query, against) => {
    expect(await (await run(query)).json()).toEqual({ rows: [] });
    expect(versionChanges).toHaveBeenCalledWith(version, against);
  });

  it("refuses someone with no access to the document", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: false, readOnly: false });
    expect((await run()).status).toBe(403);
    expect(authorizeCollabDoc).toHaveBeenCalledWith("u1", "doc:p1:body");
    expect(versionChanges).not.toHaveBeenCalled();
  });

  it("refuses a signed-out caller, an unknown comparison and a missing version", async () => {
    expect((await run("?with=other")).status).toBe(400);
    vi.mocked(prisma.collabDocumentVersion.findUnique).mockResolvedValue(null);
    expect((await run()).status).toBe(404);
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await run()).status).toBe(401);
  });
});
