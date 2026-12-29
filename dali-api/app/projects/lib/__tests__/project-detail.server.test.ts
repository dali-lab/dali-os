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
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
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
vi.mock("~/lib/infra/infra-page.server", () => ({ loadInfraCard: vi.fn().mockResolvedValue(null) }));
vi.mock("~/lib/chart-string.server", () => ({ listProjectChartStrings: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn().mockResolvedValue("tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn().mockResolvedValue(null) }));
vi.mock("~/lib/ai.server", () => ({ isAiEnabled: vi.fn().mockReturnValue(false) }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({ loadProjectDriveScope: vi.fn().mockResolvedValue(null) }));
vi.mock("~/drive/lib/drive.server", () => ({ PROJECT_PAGE_SELECT: {}, PROJECT_FILE_SELECT: {} }));
vi.mock("~/calendar/lib/upcoming-meetings.server", () => ({ loadProjectMeetings: vi.fn().mockResolvedValue([]) }));
vi.mock("~/projects/lib/overview.server", () => ({
  loadKeyDocuments: vi.fn().mockResolvedValue([]),
  loadWhatsNew: vi.fn().mockResolvedValue([]),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn() }));
vi.mock("~/lib/core-members.server", () => ({
  listActiveCoreMembers: vi.fn().mockResolvedValue([]),
  personName: vi.fn(),
}));
vi.mock("~/projects/lib/project-calendar.server", () => ({ buildProjectCalendar: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", () => ({
  resolveProjectTeam: vi.fn().mockResolvedValue({ kind: "Standard", memberIds: new Set(), source: "none" }),
  teamPeople: vi.fn().mockResolvedValue([]),
}));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import * as roles from "~/lib/roles";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { loadInfraCard } from "~/lib/infra/infra-page.server";
import { resolveProjectTeam, teamPeople } from "~/projects/lib/project-team.server";
import { loadProjectMeetings } from "~/calendar/lib/upcoming-meetings.server";
import { loadKeyDocuments, loadWhatsNew } from "~/projects/lib/overview.server";
import { loadProjectDriveScope } from "~/drive/lib/drive-scopes.server";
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
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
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
    vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(portal as never);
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

  it("gives a non-member non-Core viewer read-only data", async () => {
    const data = await load();
    expect(data).toMatchObject({
      canEdit: false,
      canViewScope: false,
      canEditScope: false,
    });
  });

  it.each([
    ["outside the project", false],
    ["on the team", true],
  ])("loads the schedule for a viewer %s", async (_who, onTeam) => {
    vi.mocked(roles.isProjectMember).mockResolvedValue(onTeam);
    await load();
    expect(loadProjectMeetings).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", viewer: { userId: "u1", onTeam } }),
    );
  });

  it("builds what's new only from the Drive items this viewer can see", async () => {
    const items = [{ id: "d1", type: "doc" }];
    vi.mocked(loadProjectDriveScope).mockResolvedValueOnce({ items } as never);
    await load();
    expect(loadWhatsNew).toHaveBeenCalledWith(expect.objectContaining({ items }));
  });

  it("offers the requirements and the latest statement of work as key documents", async () => {
    const status = (code: string, sowPageId: string | null) => ({ sowPageId, term: { id: code, code, sortKey: 1 } });
    prisma.project.findUnique.mockResolvedValue({
      ...projectRow,
      prdPageId: "prd",
      termStatuses: [status("27S", null), status("27W", "sow2"), status("26F", "sow1")],
    });
    await load();
    expect(loadKeyDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ viewerId: "u1", prdPageId: "prd", sow: { pageId: "sow2", termCode: "27W" } }),
    );
  });

  it("does not return the removed documents fields", async () => {
    const data = (await load()) as Record<string, unknown>;
    for (const key of ["documents", "pinnedDocuments", "files"]) expect(data).not.toHaveProperty(key);
  });

  it("gives the overview only the infrastructure card, with no config or org lists", async () => {
    const card = { level: "ok", headline: "Everything is running", watch: 0, neon: null, fly: null, access: null };
    vi.mocked(loadInfraCard).mockResolvedValueOnce(card as never);
    const data = (await load()) as { infra: Record<string, unknown> };
    expect(data.infra).toEqual({ card, setupErrors: [] });
    expect(loadInfraCard).toHaveBeenCalledWith("p1", expect.any(String), expect.any(Request));
  });

  it("keeps archived epics and stories out of the timeline but marks them in the board options", async () => {
    const story = (id: string, archivedAt: Date | null) => ({
      id,
      title: id,
      notes: null,
      startsAt: new Date("2026-04-06"),
      endsAt: new Date("2026-04-12"),
      priority: "Medium",
      archivedAt,
      dependencies: [],
    });
    const epic = (id: string, archivedAt: Date | null, stories: unknown[]) => ({
      id,
      title: id,
      description: null,
      startsAt: null,
      endsAt: null,
      archivedAt,
      dependencies: [],
      stories,
    });
    const gone = new Date("2026-04-01");
    prisma.project.findUnique.mockResolvedValue({
      ...projectRow,
      epics: [
        epic("live", null, [story("open", null), story("shelved", gone)]),
        epic("old", gone, [story("under-old", null)]),
      ],
    });
    const data = (await load()) as {
      epics: { id: string; stories: { id: string }[] }[];
      boardOptions: { epics: { id: string; archived?: boolean }[]; stories: { id: string; archived?: boolean }[] };
    };
    expect(data.epics.map((e) => e.id)).toEqual(["live"]);
    expect(data.epics[0].stories.map((s) => s.id)).toEqual(["open"]);
    expect(data.boardOptions.epics.map((e) => [e.id, e.archived])).toEqual([
      ["live", false],
      ["old", true],
    ]);
    expect(data.boardOptions.stories.map((s) => [s.id, s.archived])).toEqual([
      ["open", false],
      ["shelved", true],
      ["under-old", true],
    ]);
  });

  it("gives each board story its owner and dates", async () => {
    const { resolvePhotoUrl } = await import("~/lib/photo");
    vi.mocked(resolvePhotoUrl).mockImplementation(async (url) => (url ? `https://cdn.test/${url}` : null));
    const story = (id: string, priority: string | null, owner: unknown) => ({
      id,
      title: id,
      notes: null,
      startsAt: null,
      endsAt: null,
      priority,
      archivedAt: null,
      dependencies: [],
      owner,
    });
    prisma.project.findUnique.mockResolvedValue({
      ...projectRow,
      epics: [
        {
          id: "e1",
          title: "e1",
          description: null,
          startsAt: null,
          endsAt: null,
          archivedAt: null,
          dependencies: [],
          stories: [
            {
              ...story("owned", "Must", { id: "u2", firstName: "Grace", lastName: "Hopper", photoUrl: "grace.png" }),
              startsAt: new Date("2026-04-01"),
              endsAt: new Date("2026-04-12"),
            },
            story("open", null, null),
          ],
        },
      ],
    });
    const data = (await load()) as { boardOptions: { stories: unknown[] } };
    expect(data.boardOptions.stories).toEqual([
      expect.objectContaining({
        id: "owned",
        owner: { id: "u2", name: "Grace Hopper", image: "https://cdn.test/grace.png" },
        startsAt: "2026-04-01T00:00:00.000Z",
        endsAt: "2026-04-12T00:00:00.000Z",
      }),
      expect.objectContaining({ id: "open", owner: null, startsAt: null, endsAt: null }),
    ]);
  });

  it("gives each board epic its owner and stored dates", async () => {
    const { resolvePhotoUrl } = await import("~/lib/photo");
    vi.mocked(resolvePhotoUrl).mockImplementation(async (url) => (url ? `https://cdn.test/${url}` : null));
    prisma.project.findUnique.mockResolvedValue({
      ...projectRow,
      epics: [
        {
          id: "e1",
          title: "e1",
          description: null,
          startsAt: new Date("2026-04-06T00:00:00Z"),
          endsAt: new Date("2026-05-01T00:00:00Z"),
          archivedAt: null,
          dependencies: [],
          owner: { id: "u2", firstName: "Grace", lastName: "Hopper", photoUrl: "grace.png" },
          stories: [],
        },
        { id: "e2", title: "e2", description: null, startsAt: null, endsAt: null, archivedAt: null, dependencies: [], owner: null, stories: [] },
      ],
    });
    const data = (await load()) as { boardOptions: { epics: unknown[] } };
    expect(data.boardOptions.epics).toEqual([
      expect.objectContaining({
        id: "e1",
        owner: { id: "u2", name: "Grace Hopper", image: "https://cdn.test/grace.png" },
        startsAt: "2026-04-06T00:00:00.000Z",
        endsAt: "2026-05-01T00:00:00.000Z",
      }),
      expect.objectContaining({ id: "e2", owner: null, startsAt: null, endsAt: null }),
    ]);
  });

  it("offers the resolved project team as owners", async () => {
    const people = [{ id: "m1", name: "Mentor Person", image: null }];
    vi.mocked(resolveProjectTeam).mockResolvedValueOnce({
      kind: "Standard",
      memberIds: new Set(["m1"]),
      source: "term",
    });
    vi.mocked(teamPeople).mockResolvedValueOnce(people);
    const data = (await load()) as { boardOptions: { owners: unknown[] } };
    expect(resolveProjectTeam).toHaveBeenCalledWith("p1", { request: expect.any(Request) });
    expect(teamPeople).toHaveBeenCalledWith(new Set(["m1"]));
    expect(data.boardOptions.owners).toEqual(people);
  });

  it("falls back to the member list for owners when the project has no team", async () => {
    vi.mocked(roles.currentTerm).mockResolvedValue({ id: "t1", code: "26S", sortKey: 1 } as never);
    prisma.project.findUnique.mockResolvedValue({
      ...projectRow,
      assignments: [
        {
          id: "a1",
          level: "Developer",
          userId: "u3",
          termId: "t1",
          domainId: "d1",
          createdAt: new Date("2026-04-01T00:00:00Z"),
          user: { id: "u3", firstName: "Alan", lastName: "Turing", photoUrl: null },
          term: { code: "26S", sortKey: 1 },
          domain: { id: "d1", name: "Dev" },
        },
      ],
    });
    const data = (await load()) as { boardOptions: { owners: unknown[] } };
    expect(teamPeople).not.toHaveBeenCalled();
    expect(data.boardOptions.owners).toEqual([{ id: "u3", name: "Alan Turing", image: null }]);
  });

  it("has no card for a project with no infrastructure", async () => {
    const data = (await load()) as { infra: { card: unknown } };
    expect(data.infra.card).toBeNull();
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

  it("returns dependsOn on each epic and story row of the timeline", async () => {
    prisma.project.findUnique.mockResolvedValue({
      ...projectRow,
      epics: [
        {
          id: "e1",
          title: "e1",
          description: null,
          startsAt: null,
          endsAt: null,
          archivedAt: null,
          dependencies: [{ dependsOnEpicId: "e0" }],
          stories: [
            {
              id: "s1",
              title: "s1",
              notes: null,
              startsAt: null,
              endsAt: null,
              priority: null,
              archivedAt: null,
              dependencies: [{ dependsOnStoryId: "s0" }],
            },
          ],
        },
      ],
    });
    const data = (await load()) as { epics: { dependsOn: string[]; stories: { dependsOn: string[] }[] }[] };
    expect(data.epics[0].dependsOn).toEqual(["e0"]);
    expect(data.epics[0].stories[0].dependsOn).toEqual(["s0"]);
  });
});
