import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    term: { findMany: vi.fn() },
    domain: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
    partnerApplication: { findMany: vi.fn() },
    staffingCycle: { findUnique: vi.fn() },
    user: { count: vi.fn() },
    intentToWork: { findMany: vi.fn() },
    formSubmission: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("../partner-returns.server", () => ({ listReturnableProjects: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { loadPlanningData } from "../planning-gap.server";
import { buildPlanningGap } from "../planning-gap";
import { listReturnableProjects } from "../partner-returns.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const TERMS = [
  { id: "t25f", code: "25F", sortKey: 1 },
  { id: "t26w", code: "26W", sortKey: 2 },
  { id: "t26s", code: "26S", sortKey: 3 },
  { id: "t26f", code: "26F", sortKey: 4 },
];

const ada = { id: "u-ada", firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", photoUrl: "uploads/ada" };

function project(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "Example Project",
    iconEmoji: null,
    status: "Active",
    description: null,
    projectTerms: [{ termId: "t26w", pi: ada }],
    termStatuses: [],
    roleRequests: [],
    partners: [],
    planningNote: null,
    maintenancePlans: [],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.term.findMany.mockResolvedValue(TERMS);
  vi.mocked(currentTerm).mockResolvedValue(TERMS[2] as never);
  db.domain.findMany.mockResolvedValue([{ id: "eng", displayName: "Engineering" }]);
  db.project.findMany.mockResolvedValue([]);
  db.partnerApplication.findMany.mockResolvedValue([]);
  db.staffingCycle.findUnique.mockResolvedValue(null);
  db.user.count.mockResolvedValue(40);
  db.intentToWork.findMany.mockResolvedValue([]);
  db.formSubmission.findMany.mockResolvedValue([]);
  vi.mocked(listReturnableProjects).mockResolvedValue([]);
});

describe("loadPlanningData project applications", () => {
  it("links each project to its newest partner application, and leaves projects without one null", async () => {
    db.project.findMany.mockResolvedValue([project({ id: "p1" }), project({ id: "p2", name: "Lab built" })]);
    db.partnerApplication.findMany.mockImplementation(async (args: { where: Record<string, unknown> }) =>
      "resultingProjectId" in args.where && args.where.resultingProjectId !== null
        ? [
            { id: "app-return", resultingProjectId: "p1" },
            { id: "app-original", resultingProjectId: "p1" },
          ]
        : [],
    );
    const data = await loadPlanningData("t26s");
    expect(data.projectInfo.p1.applicationId).toBe("app-return");
    expect(data.projectInfo.p2.applicationId).toBeNull();
    const lookup = db.partnerApplication.findMany.mock.calls.find(
      ([args]) => (args as { where: Record<string, unknown> }).where.resultingProjectId !== null,
    )![0];
    expect(lookup).toEqual({
      where: { resultingProjectId: { in: ["p1", "p2"] } },
      orderBy: { createdAt: "desc" },
      select: { id: true, resultingProjectId: true },
    });
  });
});

describe("loadPlanningData term selection", () => {
  it("returns an empty plan when there are no terms", async () => {
    db.term.findMany.mockResolvedValue([]);
    vi.mocked(currentTerm).mockResolvedValue(null);
    const data = await loadPlanningData(null);
    expect(data).toMatchObject({ termId: null, items: [], terms: [], intentSetup: { kind: "no-form" } });
    expect(db.project.findMany).not.toHaveBeenCalled();
  });

  it("plans for the term after the current one by default, newest term first in the picker", async () => {
    const data = await loadPlanningData(null);
    expect(data.termId).toBe("t26f");
    expect(data.terms.map((t) => t.code)).toEqual(["26F", "26S", "26W", "25F"]);
    expect(data.terms.find((t) => t.isCurrent)?.code).toBe("26S");
  });

  it("falls back to the current term when it is the last one", async () => {
    vi.mocked(currentTerm).mockResolvedValue(TERMS[3] as never);
    expect((await loadPlanningData(null)).termId).toBe("t26f");
  });

  it("honors a requested term and ignores an unknown one", async () => {
    expect((await loadPlanningData("t26w")).termId).toBe("t26w");
    expect((await loadPlanningData("nope")).termId).toBe("t26f");
  });

  it("scopes queries to the chosen term and the one before it", async () => {
    await loadPlanningData("t26s");
    expect(db.project.findMany.mock.calls[0][0].where).toEqual({
      projectTerms: { some: { term: { sortKey: { lte: 3 } } } },
    });
    expect(db.project.findMany.mock.calls[0][0].select.roleRequests.where).toEqual({
      term: { sortKey: { gte: 2 } },
    });
    expect(db.partnerApplication.findMany.mock.calls[0][0].where).toMatchObject({
      resultingProjectId: null,
      targetTerms: { some: { termId: "t26s" } },
    });
  });
});

describe("loadPlanningData projects", () => {
  it("sums a new project's role-request slots per domain in the chosen term", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        projectTerms: [{ termId: "t26s", pi: ada }],
        roleRequests: [
          { termId: "t26s", domainId: "eng", slots: 2 },
          { termId: "t26s", domainId: "eng", slots: 1 },
        ],
      }),
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      key: "project:p1",
      source: "new",
      state: "Accepted",
      spotsByDomain: { eng: 3 },
      piName: "Ada Lovelace",
    });
  });

  it("lists a project with no spots in listOnlyItems, not items", async () => {
    db.project.findMany.mockResolvedValue([project({ projectTerms: [{ termId: "t26s", pi: null }] })]);
    const data = await loadPlanningData("t26s");
    expect(data.items).toEqual([]);
    expect(data.listOnlyItems.map((i) => i.refId)).toEqual(["p1"]);
  });

  it("marks a renewal undecided and uses last term's spots when this term has none", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        roleRequests: [{ termId: "t26w", domainId: "eng", slots: 4 }],
      }),
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.items[0]).toMatchObject({ source: "renewing", state: "Undecided", spotsByDomain: { eng: 4 } });
  });

  it("marks a renewal continuing when the term status says so", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        termStatuses: [{ isContinuing: true }],
        roleRequests: [{ termId: "t26s", domainId: "eng", slots: 1 }],
      }),
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.items[0]).toMatchObject({ state: "Continuing", spotsByDomain: { eng: 1 } });
  });

  it("drops a renewal that is marked not continuing", async () => {
    db.project.findMany.mockResolvedValue([
      project({ termStatuses: [{ isContinuing: false }], roleRequests: [{ termId: "t26s", domainId: "eng", slots: 1 }] }),
    ]);
    const data = await loadPlanningData("t26s");
    expect([...data.items, ...data.listOnlyItems]).toEqual([]);
  });

  it("drops an archived project that has no spots", async () => {
    db.project.findMany.mockResolvedValue([project({ status: "Archived", projectTerms: [{ termId: "t26s", pi: null }] })]);
    const data = await loadPlanningData("t26s");
    expect([...data.items, ...data.listOnlyItems]).toEqual([]);
  });

  it("keeps the PI from the latest term at or before the planned term", async () => {
    const grace = { id: "u-grace", firstName: "Grace", lastName: "Hopper", daliEmail: "grace@example.edu" };
    db.project.findMany.mockResolvedValue([
      project({
        projectTerms: [
          { termId: "t25f", pi: ada },
          { termId: "t26w", pi: grace },
          { termId: "t26f", pi: null },
        ],
        termStatuses: [{ isContinuing: true }],
      }),
    ]);
    const data = await loadPlanningData("t26s");
    expect([...data.items, ...data.listOnlyItems][0].piName).toBe("Grace Hopper");
  });
});

describe("loadPlanningData popup spots", () => {
  beforeEach(() => {
    db.domain.findMany.mockResolvedValue([
      { id: "eng", displayName: "Engineering", active: true, isSystem: false },
      { id: "des", displayName: "Design", active: true, isSystem: false },
      { id: "old", displayName: "Retired", active: false, isSystem: false },
      { id: "sys", displayName: "Core", active: true, isSystem: true },
    ]);
  });

  it("totals spots per domain for each upcoming term, sorted by domain name", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        projectTerms: [
          { termId: "t26w", pi: ada },
          { termId: "t26s", pi: ada },
          { termId: "t26f", pi: null },
        ],
        roleRequests: [
          { termId: "t26w", domainId: "eng", slots: 9 },
          { termId: "t26s", domainId: "eng", slots: 2 },
          { termId: "t26s", domainId: "eng", slots: 1 },
          { termId: "t26s", domainId: "des", slots: 1 },
          { termId: "t26f", domainId: "des", slots: 2 },
        ],
      }),
    ]);
    const { projectInfo } = await loadPlanningData("t26s");
    expect(projectInfo.p1.spotsByTerm).toEqual({
      t26s: [
        { domainId: "des", name: "Design", slots: 1 },
        { domainId: "eng", name: "Engineering", slots: 3 },
      ],
      t26f: [{ domainId: "des", name: "Design", slots: 2 }],
    });
  });

  it("gives a planned term with no role requests an empty spot list", async () => {
    db.project.findMany.mockResolvedValue([project({ projectTerms: [{ termId: "t26s", pi: null }] })]);
    const { projectInfo } = await loadPlanningData("t26s");
    expect(projectInfo.p1.spotsByTerm).toEqual({ t26s: [] });
  });

  it("does not count a later term's spots as last term's", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        projectTerms: [{ termId: "t26w", pi: ada }, { termId: "t26f", pi: ada }],
        roleRequests: [{ termId: "t26f", domainId: "eng", slots: 5 }],
      }),
    ]);
    const data = await loadPlanningData("t26s");
    expect([...data.items, ...data.listOnlyItems][0].spotsByDomain ?? {}).toEqual({});
  });

  it("offers only active, non-system domains for new spots", async () => {
    const data = await loadPlanningData("t26s");
    expect(data.spotDomains.map((d) => d.id)).toEqual(["eng", "des"]);
  });

  it("keeps retired domains but leaves system domains like Core out of the domain view", async () => {
    const data = await loadPlanningData("t26s");
    expect(data.domains.map((d) => d.id)).toEqual(["eng", "des", "old"]);
  });
});

describe("loadPlanningData planning notes", () => {
  const note = {
    body: "Waiting on budget",
    updatedAt: new Date("2026-11-05T15:00:00Z"),
    updatedBy: { firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu" },
  };

  it("puts a project's note in its popup info, and null when it has none", async () => {
    db.project.findMany.mockResolvedValue([
      project({ id: "p1", projectTerms: [{ termId: "t26s", pi: null }], planningNote: note }),
      project({ id: "p2", projectTerms: [{ termId: "t26s", pi: null }] }),
    ]);
    const { projectInfo } = await loadPlanningData("t26s");
    expect(projectInfo.p1.note).toEqual({
      body: "Waiting on budget",
      updatedAt: "2026-11-05T15:00:00.000Z",
      updatedByName: "Ada Lovelace",
    });
    expect(projectInfo.p2.note).toBeNull();
  });

  it("gives each application its title, stage, partner and note", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      {
        id: "a1",
        title: "Beacon",
        summary: null,
        iconEmoji: null,
        stage: "Interview",
        targetTerms: [],
        pi: null,
        domains: [],
        partnerOrg: { name: "Acme" },
        planningNote: note,
      },
    ]);
    const { applicationInfo } = await loadPlanningData("t26s");
    expect(applicationInfo.a1).toEqual({
      title: "Beacon",
      iconEmoji: null,
      stage: "Interview",
      partnerName: "Acme",
      note: { body: "Waiting on budget", updatedAt: "2026-11-05T15:00:00.000Z", updatedByName: "Ada Lovelace" },
      continues: null,
      summary: null,
      pi: null,
      targetTermCodes: [],
      spots: [],
    });
  });
});

describe("loadPlanningData applications", () => {
  it("turns a pipeline application into a new item with its stage and expected members", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      {
        id: "a1",
        title: "Example Org App",
        iconEmoji: null,
        stage: "Interview",
        targetTerms: [],
        pi: ada,
        domains: [
          { domainId: "eng", expectedMembers: 2 },
          { domainId: "eng", expectedMembers: 1 },
          { domainId: "des", expectedMembers: 0 },
        ],
      },
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.items).toEqual([
      expect.objectContaining({
        key: "application:a1",
        kind: "application",
        source: "new",
        state: "Interview",
        spotsByDomain: { eng: 3 },
        piName: "Ada Lovelace",
      }),
    ]);
  });

  it("puts an application with no expected members in listOnlyItems and leaves piName null without a PI", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      { id: "a2", title: "Empty", iconEmoji: null, stage: "New", targetTerms: [], pi: null, domains: [] },
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.items).toEqual([]);
    expect(data.listOnlyItems[0]).toMatchObject({ refId: "a2", piName: null });
  });
});

describe("loadPlanningData intent to work", () => {
  it("reports no replies and the no-form setup when the term has no staffing cycle", async () => {
    const data = await loadPlanningData("t26s");
    expect(db.intentToWork.findMany).not.toHaveBeenCalled();
    expect(data).toMatchObject({ replied: 0, returning: [], hasIntentData: false, roster: 40, intentSetup: { kind: "no-form" } });
  });

  const MAPPING = {
    version: 1,
    entries: [
      {
        role: "intent-status",
        label: "Are you planning on being on a project?",
        source: "question",
        questionKey: "q-status",
        statusMap: { Yes: "Returning", No: "Off", Maybe: "Unsure" },
      },
    ],
  };
  const bound = { id: "c1", formBindings: [{ columnMapping: MAPPING }], _count: { formSubmissions: 4 } };
  const sub = (userId: string, answer: string, domainIds: string[]) => ({
    userId,
    answers: { "q-status": answer },
    user: { domainEligibilities: domainIds.map((domainId) => ({ domainId })) },
  });

  it("reads each member's latest answer, so a Yes counts even without an IntentToWork row", async () => {
    db.staffingCycle.findUnique.mockResolvedValue(bound);
    db.formSubmission.findMany.mockResolvedValue([
      sub("u1", "Yes", ["eng", "eng", "des"]),
      sub("u1", "No", ["eng"]),
      sub("u2", "No", ["eng"]),
      sub("u3", "Maybe", ["des"]),
    ]);
    const data = await loadPlanningData("t26s");
    expect(db.intentToWork.findMany).not.toHaveBeenCalled();
    expect(db.formSubmission.findMany.mock.calls[0][0]).toMatchObject({
      where: { staffingCycleId: "c1", slot: "intent-to-work", userId: { not: null } },
      orderBy: { createdAt: "desc" },
    });
    expect(data.replied).toBe(3);
    expect(data.hasIntentData).toBe(true);
    expect(data.intentSetup).toEqual({ kind: "ready" });
    expect(data.returning).toEqual([{ userId: "u1", domainIds: ["eng", "des"] }]);
  });

  it("counts a member who said Yes in every domain they hold", async () => {
    db.staffingCycle.findUnique.mockResolvedValue(bound);
    db.domain.findMany.mockResolvedValue([
      { id: "pm", displayName: "Product Management", active: true, isSystem: false },
      { id: "des", displayName: "Design", active: true, isSystem: false },
      { id: "core", displayName: "Core", active: true, isSystem: true },
    ]);
    db.formSubmission.findMany.mockResolvedValue([
      sub("helen", "Yes", ["pm", "core"]),
      sub("steph", "Yes", ["pm", "des", "core"]),
      sub("alex", "Yes", ["pm"]),
    ]);
    const data = await loadPlanningData("t26s");
    const model = buildPlanningGap({
      domains: data.domains,
      items: [],
      returning: data.returning,
      includePotential: false,
      includeBacklog: false,
    });
    expect(model.rows.find((r) => r.domainId === "pm")?.intent).toBe(3);
    expect(model.rows.find((r) => r.domainId === "des")?.intent).toBe(1);
  });

  it("skips an answer the mapping can't read instead of failing the page", async () => {
    db.staffingCycle.findUnique.mockResolvedValue(bound);
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Banana", ["eng"]), sub("u2", "Yes", ["eng"])]);
    const data = await loadPlanningData("t26s");
    expect(data.returning).toEqual([{ userId: "u2", domainIds: ["eng"] }]);
    expect(data.replied).toBe(1);
  });

  it("counts nobody while the status question isn't mapped", async () => {
    db.staffingCycle.findUnique.mockResolvedValue({ ...bound, formBindings: [] });
    db.formSubmission.findMany.mockResolvedValue([sub("u1", "Yes", ["eng"])]);
    const data = await loadPlanningData("t26s");
    expect(data.returning).toEqual([]);
    expect(data.replied).toBe(0);
  });

  it("flags a bound form with submissions but no intent-status column as unmapped", async () => {
    db.staffingCycle.findUnique.mockResolvedValue({
      id: "c1",
      formBindings: [{ columnMapping: { entries: [] } }],
      _count: { formSubmissions: 5 },
    });
    const data = await loadPlanningData("t26s");
    expect(data.intentSetup).toEqual({ kind: "unmapped", submissions: 5 });
  });
});

describe("loadPlanningData returns", () => {
  it("offers past projects that can come back for the planned term", async () => {
    vi.mocked(listReturnableProjects).mockResolvedValue([{ id: "old", name: "Research Computing", lastTermCode: "25F" }]);
    const data = await loadPlanningData("t26s");
    expect(listReturnableProjects).toHaveBeenCalledWith(3);
    expect(data.returnableProjects).toEqual([{ id: "old", name: "Research Computing", lastTermCode: "25F" }]);
  });

  it("tags a returning application and names the project it continues", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      {
        id: "a1",
        title: "Research Computing",
        iconEmoji: null,
        stage: "New",
        targetTerms: [],
        pi: null,
        domains: [{ domainId: "eng", expectedMembers: 2 }],
        partnerOrg: { name: "ITC" },
        planningNote: null,
        continuesProject: {
          id: "old",
          name: "Research Computing Dashboard",
          projectTerms: [{ term: { code: "25W", sortKey: 1 } }, { term: { code: "25F", sortKey: 2 } }],
        },
      },
      { id: "a2", title: "Fresh", iconEmoji: null, stage: "New", targetTerms: [], pi: null, domains: [], continuesProject: null },
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.applicationInfo.a1.continues).toEqual({
      projectId: "old",
      name: "Research Computing Dashboard",
      lastTermCode: "25F",
    });
    expect(data.applicationInfo.a2.continues).toBeNull();
    expect(data.items.find((i) => i.refId === "a1")?.returning).toBe(true);
    expect(data.listOnlyItems.find((i) => i.refId === "a2")?.returning).toBeUndefined();
  });
});

describe("loadPlanningData popups for potential and backlog work", () => {
  it("gives an application its summary, PI, target terms and expected spots", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      {
        id: "a1",
        title: "Kiosk",
        iconEmoji: null,
        stage: "Backlog",
        summary: "A museum kiosk",
        pi: ada,
        domains: [
          { domainId: "eng", expectedMembers: 2 },
          { domainId: "des", expectedMembers: 0 },
        ],
        targetTerms: [{ term: { code: "26F", sortKey: 4 } }, { term: { code: "26S", sortKey: 3 } }],
      },
    ]);
    const { applicationInfo } = await loadPlanningData("t26s");
    expect(applicationInfo.a1).toMatchObject({
      summary: "A museum kiosk",
      pi: { userId: "u-ada", name: "Ada Lovelace" },
      targetTermCodes: ["26S", "26F"],
      spots: [{ domainId: "eng", name: "Engineering", slots: 2 }],
    });
  });

  it("gives an undecided renewal its last term, PI and spots so the popup can assign a PI", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        projectTerms: [
          { termId: "t25f", pi: null },
          { termId: "t26w", pi: ada },
        ],
        roleRequests: [{ termId: "t26w", domainId: "eng", slots: 4 }],
      }),
    ]);
    const { projectInfo } = await loadPlanningData("t26s");
    expect(projectInfo.p1.plannedTerms).toEqual([]);
    expect(projectInfo.p1.lastTerm).toEqual({
      id: "t26w",
      code: "26W",
      pi: { userId: "u-ada", name: "Ada Lovelace", photoUrl: "signed:uploads/ada" },
      spots: [{ domainId: "eng", name: "Engineering", slots: 4 }],
    });
  });

  it("leaves lastTerm empty when the project is planned ahead", async () => {
    db.project.findMany.mockResolvedValue([project({ projectTerms: [{ termId: "t26s", pi: null }] })]);
    const { projectInfo } = await loadPlanningData("t26s");
    expect(projectInfo.p1.lastTerm).toBeNull();
  });
});

describe("loadPlanningData maintenance", () => {
  it("lists projects on a maintenance plan apart from demand, with their tier and PI", async () => {
    db.project.findMany.mockResolvedValue([
      project({
        id: "kept",
        name: "Kept Alive",
        termStatuses: [{ isContinuing: false }],
        maintenancePlans: [{ plan: "Hosting", feeCents: 50000 }],
      }),
      project({ id: "p1" }),
    ]);
    const data = await loadPlanningData("t26s");
    expect(data.maintaining).toEqual([
      { projectId: "kept", name: "Kept Alive", iconEmoji: null, plan: "Hosting", piName: "Ada Lovelace" },
    ]);
    expect([...data.items, ...data.listOnlyItems].map((i) => i.refId)).not.toContain("kept");
    expect(data.projectInfo.kept.maintenance).toEqual({ plan: "Hosting", feeCents: 50000 });
    expect(data.projectInfo.p1.maintenance).toBeNull();
  });
});
