import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })) }));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: vi.fn(), hydrateAuthors: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { authorizeCollabDoc, hydrateAuthors } from "~/lib/collabAuth.server";
import { loader } from "~/routes/api.collab.versions";

const findMany = vi.mocked(prisma.collabDocumentVersion.findMany);
const run = (query = "?name=doc:p1:body") =>
  loader({ request: new Request(`http://localhost/api/collab/versions${query}`), params: {}, context: {} } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: true });
  vi.mocked(hydrateAuthors).mockResolvedValue([{ id: "u1", name: "Ada", photoUrl: null }]);
});

describe("GET /api/collab/versions", () => {
  it("lists each version with its name, authors and sources", async () => {
    findMany.mockResolvedValue([
      { id: "v1", createdAt: new Date(0), plainText: "x".repeat(300), authorIds: ["u1", "gone"], sources: ["ask-ai"], label: null },
    ] as never);
    const [row] = await (await run()).json();
    expect(row).toMatchObject({ id: "v1", label: null, sources: ["ask-ai"], authors: [{ id: "u1", name: "Ada" }] });
    expect(row.plainTextPreview).toHaveLength(201);
  });

  it("rejects someone with no access to the doc", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: false, readOnly: false });
    expect((await run()).status).toBe(403);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("needs a document name", async () => {
    expect((await run("")).status).toBe(400);
  });
});
