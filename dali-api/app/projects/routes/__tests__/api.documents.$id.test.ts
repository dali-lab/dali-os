import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), update: vi.fn(), count: vi.fn() },
    projectFile: { count: vi.fn() },
    signingDocument: { count: vi.fn() },
    rubric: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/auth", () => ({
  requireLabMemberSession: vi.fn(),
  requireProjectEditAccess: vi.fn(),
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), PAGE_ACCESS_SELECT: { id: true }, resolvePageGeneralAccess: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn().mockResolvedValue({ hasAlumniView: false }) }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  trashItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));
vi.mock("~/calendar/lib/notebooks.server", () => {
  class NotebookError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return {
    NotebookError,
    notebookErrorResponse: (err: unknown) => {
      if (err instanceof NotebookError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    },
  };
});
vi.mock("~/drive/lib/notebook-access.server", () => ({ loadManageableNotebook: vi.fn() }));
vi.mock("~/drive/lib/item-access.server", async (orig) => ({
  ...(await orig<typeof import("~/drive/lib/item-access.server")>()),
  lockedOutByLimitedFolder: vi.fn(),
}));
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { prisma } from "~/lib/db.server";
import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { getPageAccess } from "~/lib/pageAccess.server";
import { NotebookError } from "~/calendar/lib/notebooks.server";
import { loadManageableNotebook } from "~/drive/lib/notebook-access.server";
import { trashItem } from "~/drive/lib/drive-items.server";
import { lockedOutByLimitedFolder } from "~/drive/lib/item-access.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { action } from "../api.documents.$id";

const m = prisma as any;

function post(body: unknown) {
  return action({
    request: new Request("http://localhost/api/documents/p1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: { id: "p1" },
  } as any);
}
function del(query = "") {
  return action({
    request: new Request(`http://localhost/api/documents/p1${query}`, { method: "DELETE" }),
    params: { id: "p1" },
  } as any);
}

/** A personal note in My Drive, owned by u1. */
function notePage(over: Record<string, unknown> = {}) {
  return { id: "p1", workspaceType: "Member", workspaceId: "u1", parentPageId: "f1", kind: "FreeForm", ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m));
  vi.mocked(requireLabMemberSession).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "u1" } },
  } as any);
  vi.mocked(requireProjectEditAccess).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "u1" } },
  } as any);
  vi.mocked(getPageAccess).mockResolvedValue({ canEdit: false } as any);
  vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(false);
  m.page.update.mockResolvedValue({});
  m.page.count.mockResolvedValue(0);
  m.projectFile.count.mockResolvedValue(0);
  m.signingDocument.count.mockResolvedValue(0);
  m.rubric.count.mockResolvedValue(0);
  vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 0 });
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
});

/** A Lab folder — the container the delete guard has to check the contents of. */
function labFolder(over: Record<string, unknown> = {}) {
  return { id: "p1", workspaceType: "Lab", workspaceId: null, kind: "Folder", ...over };
}

describe("DELETE /api/documents/:id", () => {
  beforeEach(() => m.page.findUnique.mockResolvedValue(labFolder()));

  it("trashes through the item service as the session user and reports what went with it", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: false, archivedDescendants: 3, archivedFiles: 1 });
    const res = await del();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, archivedDescendants: 3 });
    expect(trashItem).toHaveBeenCalledWith({
      item: { type: "page", id: "p1" },
      userId: "u1",
      request: expect.any(Request),
      onlyIfEmpty: false,
    });
  });

  it("asks for the notebook guard only when ifEmpty=1 is sent", async () => {
    await del("?ifEmpty=1");
    expect(vi.mocked(trashItem).mock.calls[0][0].onlyIfEmpty).toBe(true);
  });

  it("passes on the service's refusal with its status and message", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: false, status: 409, error: "This notebook still has notes." });
    const res = await del("?ifEmpty=1");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This notebook still has notes." });
  });

  it("404s a page that isn't in a renamable workspace without calling the service", async () => {
    m.page.findUnique.mockResolvedValue(null);
    expect((await del()).status).toBe(404);
    expect(trashItem).not.toHaveBeenCalled();
  });

  it("goes through the project gate for a project page", async () => {
    m.page.findUnique.mockResolvedValue(labFolder({ workspaceType: "Project", workspaceId: "proj1" }));
    await del();
    expect(requireProjectEditAccess).toHaveBeenCalled();
    expect(trashItem).toHaveBeenCalledTimes(1);
  });
});

describe("a project page in a limited folder that shuts the project editor out", () => {
  beforeEach(() => {
    m.page.findUnique.mockResolvedValue(notePage({ workspaceType: "Project", workspaceId: "proj1" }));
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(true);
  });

  it("refuses a rename and a delete, and writes nothing", async () => {
    expect((await post({ title: "Mine now" })).status).toBe(403);
    expect((await del()).status).toBe(403);
    expect(lockedOutByLimitedFolder).toHaveBeenCalledWith("u1", "p1", expect.any(Request));
    expect(m.page.update).not.toHaveBeenCalled();
    expect(trashItem).not.toHaveBeenCalled();
  });

  it("renames as before once the folder lets them in", async () => {
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(false);
    expect((await post({ title: "Plan" })).status).toBe(200);
  });
});

describe("POST /api/documents/:id — personal notes", () => {
  it("renames the owner's own note", async () => {
    m.page.findUnique.mockResolvedValue(notePage());
    const res = await post({ title: "  Retreat notes  " });
    expect(res.status).toBe(200);
    expect(m.page.update.mock.calls[0][0].data.title).toBe("Retreat notes");
  });

  it("lets someone with an Edit share rename it", async () => {
    m.page.findUnique.mockResolvedValue(notePage({ workspaceId: "u2" }));
    vi.mocked(getPageAccess).mockResolvedValue({ canEdit: true } as any);
    const res = await post({ title: "Retreat notes" });
    expect(res.status).toBe(200);
  });

  it("404 when the caller has no edit grant on someone else's note", async () => {
    m.page.findUnique.mockResolvedValue(notePage({ workspaceId: "u2" }));
    const res = await post({ title: "Retreat notes" });
    expect(res.status).toBe(404);
    expect(m.page.update).not.toHaveBeenCalled();
  });

});

// The Lab workspace also holds the Core-scoped folders, so the bare
// lab-member gate let any member rename or delete Core's Agreements folder
// through this endpoint. The Drive hid those folders; the API didn't.
describe("Lab pages resolve through getPageAccess, not bare lab membership", () => {
  it("404s a rename when the caller can't edit the page", async () => {
    m.page.findUnique.mockResolvedValue(labFolder({ kind: "FreeForm" }));
    vi.mocked(getPageAccess).mockResolvedValue({ canEdit: false } as any);
    const res = await post({ title: "Renamed" });
    expect(res.status).toBe(404);
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("allows a rename when the caller can edit", async () => {
    m.page.findUnique.mockResolvedValue(labFolder({ kind: "FreeForm" }));
    vi.mocked(getPageAccess).mockResolvedValue({ canEdit: true } as any);
    expect((await post({ title: "Renamed" })).status).toBe(200);
  });
});

// The Drive's Education space routes rename and delete through this endpoint,
// and the route used to reject EducationOffering outright — so neither worked
// anywhere in that space.
describe("EducationOffering pages", () => {
  const offeringPage = (over: Record<string, unknown> = {}) => ({
    id: "p1",
    workspaceType: "EducationOffering",
    workspaceId: "off1",
    kind: "FreeForm",
    ...over,
  });

  it("renames one the caller can edit", async () => {
    m.page.findUnique.mockResolvedValue(offeringPage());
    vi.mocked(getPageAccess).mockResolvedValue({ canEdit: true } as any);
    const res = await post({ title: "Week 3 notes" });
    expect(res.status).toBe(200);
    expect(m.page.update.mock.calls[0][0].data.title).toBe("Week 3 notes");
  });

  it("404s for a student with no edit grant", async () => {
    m.page.findUnique.mockResolvedValue(offeringPage());
    vi.mocked(getPageAccess).mockResolvedValue({ canEdit: false } as any);
    expect((await post({ title: "x" })).status).toBe(404);
    expect(m.page.update).not.toHaveBeenCalled();
  });
});

describe("POST /api/documents/:id — notebooks", () => {
  const notebook = (over: Record<string, unknown> = {}) => labFolder({ kind: "Notebook", ...over });

  beforeEach(() => {
    vi.mocked(getPageAccess).mockResolvedValue({ canEdit: true } as any);
  });

  it("renames a notebook for a manager", async () => {
    m.page.findUnique.mockResolvedValue(notebook());
    expect((await post({ title: "Renamed" })).status).toBe(200);
    expect(loadManageableNotebook).toHaveBeenCalledWith("p1", "u1", expect.any(Request));
    expect(m.page.update.mock.calls[0][0].data.title).toBe("Renamed");
  });

  it("refuses a rename from an editor who cannot manage the notebook", async () => {
    m.page.findUnique.mockResolvedValue(notebook());
    vi.mocked(loadManageableNotebook).mockRejectedValue(new NotebookError("You can't manage this notebook", 403));
    expect((await post({ title: "Renamed" })).status).toBe(403);
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("does not ask for manage authority when only the icon changes", async () => {
    m.page.findUnique.mockResolvedValue(notebook());
    expect((await post({ iconEmoji: "x" })).status).toBe(200);
    expect(loadManageableNotebook).not.toHaveBeenCalled();
  });
});

describe("POST /api/documents/:id — names", () => {
  it("stores a numbered title when the name is already used by the same kind in the same folder", async () => {
    m.page.findUnique.mockResolvedValue(notePage());
    vi.mocked(uniqueTitle).mockResolvedValueOnce("Retreat notes 2");
    const res = await post({ title: "Retreat notes" });
    expect(res.status).toBe(200);
    expect(m.page.update.mock.calls[0][0].data.title).toBe("Retreat notes 2");
    expect(uniqueTitle).toHaveBeenCalledWith({
      workspaceType: "Member",
      workspaceId: "u1",
      parentPageId: "f1",
      kind: "FreeForm",
      title: "Retreat notes",
      excludeId: "p1",
    });
  });

  it("does not check a change that leaves the title alone", async () => {
    m.page.findUnique.mockResolvedValue(notePage());
    const res = await post({ iconEmoji: "x" });
    expect(res.status).toBe(200);
    expect(uniqueTitle).not.toHaveBeenCalled();
  });
});
