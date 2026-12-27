import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/handle.server", () => ({ assignHandleIfMissing: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/admin/lib/eligibility.server", () => ({ addOrUpdateEligibility: vi.fn() }));
vi.mock("~/lib/dartmouth-people", () => ({ peopleByNetId: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { emit } from "~/lib/events/emit.server";
import { peopleByNetId } from "~/lib/dartmouth-people";
import { assignHandleIfMissing } from "~/lib/handle.server";
import { runCreateMember, CREATE_MEMBER_TOOL } from "~/mcp/tools/admin/create-member";
import type { McpCtx } from "~/mcp/registry";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

function makeCtx(userId = "core-u1"): McpCtx {
  return {
    user: {
      id: userId,
      daliEmail: null,
      dartmouthEmail: null,
      netId: null,
      firstName: "Core",
      lastName: "User",
    },
    scopes: ["mcp:admin"],
    request: new Request("https://example.com"),
  };
}

const BASE = { firstName: "Ada", lastName: "Lovelace" };
const PERSON = {
  dartmouthAffiliation: "ALUMNI",
  isAlum: true,
  isStudent: false,
  classYear: 2019,
  departmentClass: "'19",
  email: "ada.lovelace.19@dartmouth.edu",
  name: "Ada Lovelace",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  (mockPrisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
  mockPrisma.user.findFirst.mockResolvedValue(null);
  mockPrisma.user.create = vi.fn().mockResolvedValue({ id: "new-1" });
  mockPrisma.user.update.mockResolvedValue({});
  mockPrisma.application.findMany.mockResolvedValue([]);
  mockPrisma.dALIMember = {
    findUnique: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({ id: "m1" }),
  };
});

describe("create_member", () => {
  it("requires the mcp:admin scope", () => {
    expect(CREATE_MEMBER_TOOL.requiredScope).toBe("mcp:admin");
  });

  it("rejects unknown properties and requires only the name", () => {
    expect(CREATE_MEMBER_TOOL.inputSchema.additionalProperties).toBe(false);
    expect(CREATE_MEMBER_TOOL.inputSchema.required).toEqual(["firstName", "lastName"]);
  });

  it("declares every identity and profile property", () => {
    expect(Object.keys(CREATE_MEMBER_TOOL.inputSchema.properties)).toEqual(
      expect.arrayContaining([
        "email",
        "daliEmail",
        "dartmouthEmail",
        "personalEmail",
        "netId",
        "githubUsername",
        "phoneNumber",
        "birthday",
        "dietaryRestrictions",
      ]),
    );
  });

  it("works with only a daliEmail and passes the new fields to the helper", async () => {
    await runCreateMember(makeCtx(), {
      ...BASE,
      daliEmail: "ada@dali.dartmouth.edu",
      netId: "F001",
      githubUsername: "ada",
      phoneNumber: "603-555-0100",
      birthday: "2001-02-03",
      dietaryRestrictions: "vegan",
    });
    expect(mockPrisma.user.create.mock.calls[0][0].data).toMatchObject({
      daliEmail: "ada@dali.dartmouth.edu",
      netId: "f001",
      githubUsername: "ada",
      phoneNumber: "603-555-0100",
      birthday: new Date("2001-02-03T00:00:00.000Z"),
      dietaryRestrictions: "vegan",
    });
  });

  it("throws InvalidError when no email field is given", async () => {
    await expect(runCreateMember(makeCtx(), BASE)).rejects.toMatchObject({
      name: "McpInvalidError",
      message: "An email is required.",
    });
  });

  describe("NetID with no email", () => {
    it("fills the email and class year from the Dartmouth directory", async () => {
      vi.mocked(peopleByNetId).mockResolvedValue(PERSON);
      await runCreateMember(makeCtx(), { ...BASE, netId: "F00ABCD" });
      expect(peopleByNetId).toHaveBeenCalledWith("f00abcd");
      expect(mockPrisma.user.create.mock.calls[0][0].data).toMatchObject({
        netId: "f00abcd",
        dartmouthEmail: "ada.lovelace.19@dartmouth.edu",
        classYear: 2019,
      });
    });

    it("keeps a class year the caller gave over the directory's", async () => {
      vi.mocked(peopleByNetId).mockResolvedValue(PERSON);
      await runCreateMember(makeCtx(), { ...BASE, netId: "f00abcd", classYear: 2020 });
      expect(mockPrisma.user.create.mock.calls[0][0].data.classYear).toBe(2020);
    });

    it("creates the member with no email when the directory has no record", async () => {
      vi.mocked(peopleByNetId).mockResolvedValue(null);
      await runCreateMember(makeCtx(), { ...BASE, netId: "f00abcd" });
      const data = mockPrisma.user.create.mock.calls[0][0].data;
      expect(data.netId).toBe("f00abcd");
      expect(data.dartmouthEmail).toBeUndefined();
    });

    it("creates the member with no email when the directory record has none", async () => {
      vi.mocked(peopleByNetId).mockResolvedValue({ ...PERSON, email: null });
      await runCreateMember(makeCtx(), { ...BASE, netId: "f00abcd" });
      expect(mockPrisma.user.create.mock.calls[0][0].data.netId).toBe("f00abcd");
    });

    it("writes nothing when the directory lookup fails", async () => {
      vi.mocked(peopleByNetId).mockRejectedValue(new Error("HTTP 503"));
      await expect(runCreateMember(makeCtx(), { ...BASE, netId: "f00abcd" })).rejects.toThrow(
        "Dartmouth directory lookup failed",
      );
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
    });

    it("skips the directory when an email is given", async () => {
      await runCreateMember(makeCtx(), {
        ...BASE,
        netId: "f00abcd",
        personalEmail: "ada@example.edu",
      });
      expect(peopleByNetId).not.toHaveBeenCalled();
    });
  });

  it("throws Forbidden and writes nothing for a non-core caller", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runCreateMember(makeCtx(), { ...BASE, email: "ada@example.com" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  describe("email routing", () => {
    it.each([
      ["Ada@DALI.Dartmouth.edu", { daliEmail: "ada@dali.dartmouth.edu" }],
      ["Ada@Dartmouth.edu", { dartmouthEmail: "ada@dartmouth.edu" }],
      ["Ada@Example.com", { personalEmail: "ada@example.com" }],
    ])("routes %s", async (email, expected) => {
      await runCreateMember(makeCtx(), { ...BASE, email });
      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining(expected),
        select: { id: true },
      });
    });

    it("stores the optional dartmouth alias beside a non-dartmouth primary", async () => {
      await runCreateMember(makeCtx(), {
        ...BASE,
        email: "ada@example.com",
        dartmouthEmail: "Ada@Dartmouth.edu",
      });
      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          personalEmail: "ada@example.com",
          dartmouthEmail: "ada@dartmouth.edu",
        }),
        select: { id: true },
      });
    });
  });

  it("creates a new member with a DALIMember marker and a handle", async () => {
    const out = await runCreateMember(makeCtx(), {
      ...BASE,
      email: "ada@example.com",
      classYear: 2027,
      major: " Math ",
    });
    expect(mockPrisma.user.create).toHaveBeenCalledWith({
      data: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        personalEmail: "ada@example.com",
        major: "Math",
        majors: ["Math"],
        classYear: 2027,
        daliMember: { create: {} },
      },
      select: { id: true },
    });
    expect(assignHandleIfMissing).toHaveBeenCalledWith("new-1");
    expect(out).toEqual({ id: "new-1", created: true });
  });

  it("promotes an existing user and reports created false", async () => {
    mockPrisma.user.findFirst.mockResolvedValue({
      id: "existing-1",
      dartmouthEmail: null,
      daliMember: null,
    });
    const out = await runCreateMember(makeCtx(), { ...BASE, email: "ada@example.com" });
    expect(mockPrisma.dALIMember.create).toHaveBeenCalledWith({ data: { userId: "existing-1" } });
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
    expect(assignHandleIfMissing).not.toHaveBeenCalled();
    expect(out).toEqual({ id: "existing-1", created: false });
  });

  describe("open hiring applications", () => {
    const released = (type: string) => ({ stage: "Released", type, interviewRoundId: null });
    const application = (domain: Record<string, unknown> = {}, statusUpdates = ["Submitted"]) => {
      const updates = statusUpdates.map((newStatus, i) => ({ newStatus, createdAt: new Date(2026, 9, i + 1) }));
      return {
        id: "app-1",
        applicationType: "Standard",
        statusUpdates: updates,
        applicationCycle: { id: "c1", name: "Fall 2026 Hiring", statusUpdates: [{ newStatus: "UnderReview" }] },
        domainApplications: [
          {
            id: "da-1",
            submittedAt: new Date(2026, 9, 1),
            closureReason: null,
            decisions: [],
            interviews: [],
            application: { statusUpdates: updates },
            domain: { name: "Data Development" },
            ...domain,
          },
        ],
      };
    };
    const promote = (app: ReturnType<typeof application>) => {
      mockPrisma.user.findFirst.mockResolvedValue({ id: "existing-1", dartmouthEmail: null, daliMember: null });
      mockPrisma.application.findMany.mockResolvedValue([app]);
      return runCreateMember(makeCtx(), { ...BASE, email: "ada@example.com" });
    };

    it.each([
      ["undecided", {}],
      ["invited to interview", { decisions: [released("InvitedToInterview")] }],
      [
        "interviewed",
        {
          decisions: [released("InvitedToInterview")],
          interviews: [{ status: "Completed", interviewRoundId: "interviews" }],
        },
      ],
      ["accepted but not released", { decisions: [{ ...released("Accepted"), stage: "Final" }] }],
    ])("still promotes and warns when an application is %s", async (_label, domain) => {
      const out = await promote(application(domain));
      expect(mockPrisma.dALIMember.create).toHaveBeenCalledWith({ data: { userId: "existing-1" } });
      expect(mockPrisma.application.findMany.mock.calls[0][0].where).toEqual({ userId: "existing-1" });
      expect(out).toEqual({
        id: "existing-1",
        created: false,
        warnings: [expect.stringMatching(/Data Development application in Fall 2026 Hiring.*\/hiring\/applications\/da-1/)],
      });
    });

    it("points a waitlisted applicant at Waitlists", async () => {
      const out = await promote(application({ decisions: [released("Waitlisted")] }));
      expect(out).toMatchObject({ warnings: [expect.stringContaining("/hiring/waitlists")] });
    });

    it.each([
      ["accepted", application({ decisions: [released("Accepted")] })],
      ["rejected", application({ decisions: [released("Rejected")] })],
      ["closed by another acceptance", application({ closureReason: "AcceptedElsewhere" })],
      ["withdrawn", application({}, ["Submitted", "Withdrawn"])],
      ["never submitted", application({ submittedAt: null }, ["Draft"])],
    ])("does not warn when the application is %s", async (_label, app) => {
      expect(await promote(app)).toEqual({ id: "existing-1", created: false });
    });
  });

  it.each([
    [{ dartmouthEmail: "ada@gmail.com" }, "The Dartmouth email must be an @dartmouth.edu address."],
    [{ classYear: 1800 }, "Class year must be a 4-digit year."],
    [{ classYear: 2101 }, "Class year must be a 4-digit year."],
    [{ classYear: 2020.5 }, "Class year must be a 4-digit year."],
  ])("throws InvalidError for %j", async (extra, message) => {
    await expect(
      runCreateMember(makeCtx(), { ...BASE, email: "ada@example.com", ...extra }),
    ).rejects.toMatchObject({ name: "McpInvalidError", status: 400, message });
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
  });

  it("emits member.created attributed to the caller with the request", async () => {
    const ctx = makeCtx("core-u9");
    await runCreateMember(ctx, { ...BASE, email: "ada@example.com" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "member.created",
      entityId: "new-1",
      actor: { kind: "member", userId: "core-u9" },
      data: { source: "created" },
      auditMetadata: { created: true },
      request: ctx.request,
    });
  });
});
