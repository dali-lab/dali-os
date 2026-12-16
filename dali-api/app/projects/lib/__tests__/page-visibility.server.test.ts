import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: vi.fn() } } }));
vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn(), requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_req: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/drive/lib/page-update.server", () => ({ setPageVisibility: vi.fn() }));
vi.mock("~/drive/lib/item-access.server", () => ({ lockedOutByLimitedFolder: vi.fn() }));
vi.mock("~/drive/lib/page-pin.server", () => ({ setPagePinned: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { setPageVisibility } from "~/drive/lib/page-update.server";
import { setPagePinned } from "~/drive/lib/page-pin.server";
import { lockedOutByLimitedFolder } from "~/drive/lib/item-access.server";
import { handlePageVisibility } from "../page-visibility.server";
import { action as pin } from "~/projects/routes/api.pages.$id.pin";

const post = (body: unknown) =>
  new Request("http://localhost/api/pages/p1/x", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.page.findUnique).mockResolvedValue({ id: "p1", workspaceType: "Project", workspaceId: "proj", archivedAt: null } as never);
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(false);
});

describe.each(["partnerVisible", "publicVisible"] as const)("%s toggle on a project page", (field) => {
  it("refuses a project editor a limited folder shuts out", async () => {
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(true);
    const request = post({ [field]: true });
    expect((await handlePageVisibility(request, "p1", field)).status).toBe(403);
    expect(lockedOutByLimitedFolder).toHaveBeenCalledWith("u1", "p1", request);
    expect(setPageVisibility).not.toHaveBeenCalled();
  });

  it("flips the flag for a project editor who is not shut out", async () => {
    expect((await handlePageVisibility(post({ [field]: true }), "p1", field)).status).toBe(200);
    expect(setPageVisibility).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", field, value: true, actorId: "u1" }));
  });
});

describe("POST /api/pages/:id/pin", () => {
  const run = (request: Request) => pin({ request, params: { id: "p1" } } as never);

  it("refuses a project editor a limited folder shuts out", async () => {
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(true);
    expect((await run(post({ pinned: true }))).status).toBe(403);
    expect(setPagePinned).not.toHaveBeenCalled();
  });

  it("refuses a lab member shut out of a limited Lab or Core folder", async () => {
    vi.mocked(prisma.page.findUnique).mockResolvedValue({ id: "p1", workspaceType: "Core", workspaceId: null, archivedAt: null } as never);
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(true);
    expect((await run(post({ pinned: true }))).status).toBe(403);
    expect(setPagePinned).not.toHaveBeenCalled();
  });

  it("pins for a project editor who is not shut out", async () => {
    expect((await run(post({ pinned: true }))).status).toBe(200);
    expect(setPagePinned).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", pinned: true, actorId: "u1" }));
  });
});
