import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/betterauth-compat.server", () => ({ resolveBetterAuthAuth: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({ isCurrentTermInstructor: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  getUserRoles: vi.fn(),
  isCore: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  isProjectMember: vi.fn(),
}));

import { requireCore, requireCoreOrDomainLead, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { resolveBetterAuthAuth } from "~/lib/betterauth-compat.server";
import { getUserRoles, isCore, isProjectMember } from "~/lib/roles";

const rolesOf = (over: Record<string, boolean>) =>
  ({ isCore: false, isDomainLead: false, ...over }) as Awaited<ReturnType<typeof getUserRoles>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveBetterAuthAuth).mockResolvedValue({
    user: { sub: "ada", email: "ada@example.edu", type: "member" },
    sessionId: "s1",
  } as never);
});

describe("requireCore", () => {
  it("passes the request to the role check so it shares the per-request memo", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const req = new Request("http://localhost/x");
    const res = await requireCore(req);
    expect(res.ok).toBe(true);
    expect(isCore).toHaveBeenCalledWith("ada", req);
  });

  it("denies a user who is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = await requireCore(new Request("http://localhost/x"));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });
});

describe("requireCoreOrDomainLead", () => {
  it("reads roles once with the request", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(rolesOf({ isCore: true }));
    const req = new Request("http://localhost/x");
    const res = await requireCoreOrDomainLead(req);
    expect(res.ok).toBe(true);
    expect(getUserRoles).toHaveBeenCalledTimes(1);
    expect(getUserRoles).toHaveBeenCalledWith("ada", req);
  });

  it("allows a domain lead who is not Core", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(rolesOf({ isDomainLead: true }));
    const res = await requireCoreOrDomainLead(new Request("http://localhost/x"));
    expect(res.ok).toBe(true);
  });

  it("denies someone who is neither", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(rolesOf({}));
    const res = await requireCoreOrDomainLead(new Request("http://localhost/x"));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });
});

describe("requireProjectEditAccess", () => {
  const edit = () => requireProjectEditAccess(new Request("http://localhost/x"), "p1");
  const projectKind = (kind: string | null) =>
    (prisma.project.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(kind ? { kind } : null);

  it("lets Core and project members in without asking about instructors", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect((await edit()).ok).toBe(true);
    expect(isCurrentTermInstructor).not.toHaveBeenCalled();
  });

  it("lets a current-term instructor onto the Education board", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    projectKind("EducationBoard");
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect((await edit()).ok).toBe(true);
  });

  it("refuses an instructor outside the term", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    projectKind("EducationBoard");
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(false);
    const res = await edit();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it("does not extend instructor access to other boards", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    projectKind("CoreBoard");
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect((await edit()).ok).toBe(false);
    expect(isCurrentTermInstructor).not.toHaveBeenCalled();
  });
});
