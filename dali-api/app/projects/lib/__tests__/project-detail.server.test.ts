import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, projectRow } = vi.hoisted(() => {
  const projectRow = {
    id: "p1",
    name: "Atlas",
    kind: "Standard",
    description: null,
    status: "Active",
    maintenancePlans: [],
    calendarEmail: null,
    teamGroupEmail: null,
    imageUrl: null,
    iconEmoji: null,
    repoUrls: [],
    figmaUrls: [],
    deploymentUrl: null,
    githubTeamSlug: null,
    slackChannelName: null,
    slackChannelId: null,
    tasks: [],
    epics: [],
    assignments: [],
    projectTerms: [],
    domains: [],
    termStatuses: [],
    partners: [],
    termCount: 1,
  };
  const model = (): unknown =>
    new Proxy({} as Record<string, unknown>, {
      get(ops, op: string) {
        ops[op] ??= vi.fn().mockResolvedValue(op === "findUnique" || op === "findFirst" ? null : []);
        return ops[op];
      },
    });
  const prismaMock: Record<string, unknown> = new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      if (key === "$transaction") return vi.fn().mockResolvedValue([]);
      target[key] ??= model();
      return target[key];
    },
  });
  return { prismaMock, projectRow };
});

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectNonMemberToPortal: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  getUserRoles: vi.fn(),
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  canManageStaffing: vi.fn(),
  currentTerm: vi.fn(),
  isLabMentor: vi.fn(),
}));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/reference-cache.server", () => ({ activeDomainOptions: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/infra/dashboard.server", () => ({
  listKnownOrgs: vi.fn(),
  loadProjectInfra: vi.fn().mockResolvedValue(null),
}));
vi.mock("~/lib/chart-string.server", () => ({ listProjectChartStrings: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn().mockResolvedValue("tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn().mockResolvedValue(null) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn().mockResolvedValue(false) }));
vi.mock("~/lib/ai.server", () => ({ isAiEnabled: vi.fn().mockReturnValue(false) }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({ loadProjectDriveScope: vi.fn().mockResolvedValue(null) }));
vi.mock("~/drive/lib/drive.server", () => ({ PROJECT_PAGE_SELECT: {}, PROJECT_FILE_SELECT: {} }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn() }));
vi.mock("~/lib/core-members.server", () => ({
  listActiveCoreMembers: vi.fn().mockResolvedValue([]),
  personName: vi.fn(),
}));
vi.mock("~/projects/lib/project-calendar.server", () => ({ buildProjectCalendar: vi.fn() }));

import { requireAuth, redirectNonMemberToPortal } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import * as roles from "~/lib/roles";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { listKnownOrgs, loadProjectInfra } from "~/lib/infra/dashboard.server";
import { loadProjectDetail } from "../project-detail.server";

const prisma = prismaMock as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const load = () =>
  loadProjectDetail({ request: new Request("https://dali.test/projects/p1"), params: { id: "p1" } });

const memberRoles = { isCore: false } as never;

beforeEach(() => {
  vi.clearAllMocks();
  prisma.project.findUnique.mockReset();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: "u1", firstName: "Ada", lastName: "Lovelace", email: "ada@example.edu" },
  } as never);
  vi.mocked(redirectNonMemberToPortal).mockResolvedValue(null as never);
  vi.mocked(roles.getUserRoles).mockResolvedValue(memberRoles);
  vi.mocked(roles.isProjectMember).mockResolvedValue(false);
  vi.mocked(roles.canManageStaffing).mockResolvedValue(false);
  vi.mocked(roles.isLabMentor).mockResolvedValue(false);
  vi.mocked(roles.currentTerm).mockResolvedValue(null as never);
  prisma.project.findUnique.mockResolvedValue(projectRow);
});

describe("loadProjectDetail", () => {
  it("redirects a logged-out visitor to login", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    const login = new Response(null, { status: 302 });
    vi.mocked(redirectToLogin).mockReturnValue(login as never);
    expect(await load()).toBe(login);
  });

  it("returns the portal redirect for a non-member", async () => {
    const portal = new Response(null, { status: 302 });
    vi.mocked(redirectNonMemberToPortal).mockResolvedValue(portal as never);
    expect(await load()).toBe(portal);
  });

  it("redirects the alumni outreach board to the Alumni page, carrying the open task", async () => {
    prisma.project.findUnique.mockResolvedValue({ ...projectRow, kind: "AlumniOutreach" });
    const res = await loadProjectDetail({
      request: new Request("https://dali.test/projects/p1?tab=board&task=t1"),
      params: { id: "p1" },
    }).catch((r: Response) => r);
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).headers.get("Location")).toBe("/core/alumni?task=t1");
  });

  it("throws a 404 for an unknown project", async () => {
    prisma.project.findUnique.mockResolvedValue(null);
    await expect(load()).rejects.toMatchObject({ status: 404 });
    expect(recordRouteVisit).not.toHaveBeenCalled();
  });

  it("gives a non-member non-Core viewer read-only data with no recent activity", async () => {
    const data = await load();
    expect(data).toMatchObject({
      canEdit: false,
      canViewScope: false,
      canEditScope: false,
      recentActivity: [],
    });
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it("loads recent activity for an editor", async () => {
    vi.mocked(roles.isProjectMember).mockResolvedValue(true);
    const data = await load();
    expect(data).toMatchObject({ canEdit: true });
    expect(prisma.auditLog.findMany).toHaveBeenCalled();
  });

  it("does not return the removed documents fields", async () => {
    const data = (await load()) as Record<string, unknown>;
    for (const key of ["documents", "pinnedDocuments", "files"]) expect(data).not.toHaveProperty(key);
  });

  it("gives an editor infra data without change requests", async () => {
    vi.mocked(roles.isProjectMember).mockResolvedValue(true);
    const data = (await load()) as { infra: Record<string, unknown> };
    expect(data.infra).toHaveProperty("config");
    expect(data.infra).not.toHaveProperty("requests");
  });
});

describe("loadProjectDetail overview", () => {
  const partnerRow = {
    id: "pp1",
    startedAt: null,
    endedAt: null,
    partnerOrg: { id: "o1", name: "Green Mountain Parks", logoUrl: null, website: null, memberships: [] },
  };
  const term = {
    id: "t1",
    code: "27W",
    sortKey: 5,
    startDate: new Date("2026-12-01"),
    endDate: new Date("2027-03-01"),
  };
  const meeting = { scheduledAt: new Date("2026-12-09T15:00:00Z") };
  const renewal = { nextStepDueAt: new Date("2027-01-15T12:00:00Z") };

  beforeEach(() => {
    prisma.partnerMeeting.findFirst.mockReset().mockResolvedValue(null);
    prisma.projectTermStatus.findFirst.mockReset().mockResolvedValue(null);
  });

  it("reports no check-in and skips the lookup when no partner is linked", async () => {
    const data = (await load()) as { overview: unknown };
    expect(data.overview).toEqual({ partnerCheckInAt: null, renewalDecisionDueAt: null });
    expect(prisma.partnerMeeting.findFirst).not.toHaveBeenCalled();
  });

  it("looks up the next future meeting of the partner application that became this project", async () => {
    prisma.project.findUnique.mockResolvedValue({ ...projectRow, partners: [partnerRow] });
    prisma.partnerMeeting.findFirst.mockResolvedValue(meeting);
    const data = (await load()) as { overview: { partnerCheckInAt: string | null } };
    expect(data.overview.partnerCheckInAt).toBe("2026-12-09T15:00:00.000Z");
    const arg = prisma.partnerMeeting.findFirst.mock.calls[0][0];
    expect(arg.where.application).toEqual({ resultingProjectId: "p1" });
    expect(arg.where.scheduledAt.gte).toBeInstanceOf(Date);
    expect(arg.orderBy).toEqual({ scheduledAt: "asc" });
  });

  it("never reads the renewal decision date for a non-Core viewer", async () => {
    vi.mocked(roles.currentTerm).mockResolvedValue(term as never);
    prisma.projectTermStatus.findFirst.mockResolvedValue(renewal);
    const data = (await load()) as { overview: { renewalDecisionDueAt: string | null } };
    expect(data.overview.renewalDecisionDueAt).toBeNull();
    expect(prisma.projectTermStatus.findFirst).not.toHaveBeenCalled();
  });

  it("gives Core the current term's renewal decision date", async () => {
    vi.mocked(roles.getUserRoles).mockResolvedValue({ isCore: true } as never);
    vi.mocked(roles.isCore).mockResolvedValue(true);
    vi.mocked(roles.currentTerm).mockResolvedValue(term as never);
    prisma.projectTermStatus.findFirst.mockResolvedValue(renewal);
    const data = (await load()) as { overview: { renewalDecisionDueAt: string | null } };
    expect(data.overview.renewalDecisionDueAt).toBe("2027-01-15T12:00:00.000Z");
    expect(prisma.projectTermStatus.findFirst.mock.calls[0][0].where).toMatchObject({
      projectId: "p1",
      termId: "t1",
    });
  });
});

describe("loadProjectDetail Vaultwarden projection", () => {
  const vault = {
    group: { id: "g1", name: "Atlas", externalId: null },
    members: [
      { id: "m1", email: "ada@example.edu", name: "Ada", status: 2, type: 2, twoFactorEnabled: false, staffed: true },
      { id: "m2", email: "alan@example.edu", name: null, status: -1, type: 2, twoFactorEnabled: true, staffed: false },
    ],
    collections: [],
    missing: [{ userId: "u2", name: "Grace", email: "grace@example.edu" }],
    noEmail: [],
    awaitingConfirm: 0,
  };
  const groups = [{ id: "g1", name: "Atlas", linkedProjectId: "p1" }];

  beforeEach(() => {
    vi.mocked(loadProjectInfra).mockResolvedValue({ vault } as never);
    vi.mocked(listKnownOrgs).mockResolvedValue({ fly: [], neon: [], vaultGroups: groups, vaultCollections: [] });
  });

  type Infra = { view: { vault: typeof vault & { hidden?: unknown } }; knownOrgs: { vaultGroups: unknown } };
  const infraOf = async () => ((await load()) as unknown as { infra: Infra }).infra;

  it("gives a viewer who can't edit counts only, with no emails, statuses, or 2FA", async () => {
    const infra = await infraOf();
    expect(infra.view.vault.members).toEqual([]);
    expect(infra.view.vault.missing).toEqual([]);
    expect(infra.view.vault.hidden).toEqual({ members: 2, notStaffed: 1, missing: 1, noEmail: 0 });
    expect(JSON.stringify(infra.view)).not.toContain("@example.edu");
  });

  it("gives a staffed member the full group but no group picker", async () => {
    vi.mocked(roles.isProjectMember).mockResolvedValue(true);
    const infra = await infraOf();
    expect(infra.view.vault.members.map((m) => m.email)).toEqual(["ada@example.edu", "alan@example.edu"]);
    expect(infra.knownOrgs.vaultGroups).toBeNull();
  });

  it("gives Core the full group and the group picker", async () => {
    vi.mocked(roles.getUserRoles).mockResolvedValue({ isCore: true } as never);
    const infra = await infraOf();
    expect(infra.view.vault.members).toHaveLength(2);
    expect(infra.knownOrgs.vaultGroups).toEqual(groups);
  });
});
