import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const ROW = {
  id: "r1",
  isStaff: true,
  membershipStatus: "Active",
  serviceAccount: null,
  applicants: "Students",
  sortKey: 1,
  domainId: "d1",
  termId: "t1",
  userId: "u1",
};

vi.mock("~/lib/db.server", () => {
  const answer = (method: string) => {
    if (method === "findMany") return [ROW];
    if (method === "count") return 1;
    return ROW;
  };
  const model = new Proxy({}, { get: (_t, method) => async () => answer(String(method)) });
  return { prisma: new Proxy({}, { get: () => model }) };
});

import {
  ELEVATED_ROLE_HELPERS,
  MEMBER_LEVEL_ROLE_HELPERS,
  runWithoutElevatedRoles,
} from "~/lib/elevated-roles.server";
import { getUserRoles } from "~/lib/roles";

type Helper = (...args: unknown[]) => unknown;

const MODULES: Record<keyof typeof ELEVATED_ROLE_HELPERS, () => Promise<Record<string, unknown>>> = {
  "~/lib/roles": () => import("~/lib/roles"),
  "~/hiring/lib/cycle-access.server": () => import("~/hiring/lib/cycle-access.server"),
  "~/hiring/lib/my-work.server": () => import("~/hiring/lib/my-work.server"),
  "~/admin/lib/role-grants.server": () => import("~/admin/lib/role-grants.server"),
  "~/lib/offering-manager.server": () => import("~/lib/offering-manager.server"),
  "~/projects/lib/education-board.server": () => import("~/projects/lib/education-board.server"),
  "~/resources/lib/resources.server": () => import("~/resources/lib/resources.server"),
};

const ARGS: Record<string, (request: Request) => unknown[]> = {
  isAdminViaEnv: () => ["u1"],
  isCore: (r) => ["u1", r],
  isAdmin: () => ["u1"],
  isStaff: () => ["u1"],
  isInstructor: () => ["u1"],
  canViewForms: (r) => ["u1", r],
  canViewStaffing: (r) => ["u1", r],
  canManageStaffing: (r) => ["u1", r],
  isDomainLead: (r) => ["u1", r],
  isLeadOfDomain: (r) => ["u1", "d1", r],
  leadDomainIds: (r) => ["u1", r],
  isCycleAdmin: () => ["u1", "c1"],
  isDomainLeadForCycle: () => ["u1", "c1"],
  isLabMentor: (r) => ["u1", "t1", r],
  hasCycleAccess: () => ["u1", "c1"],
  canManageCycle: () => ["u1", "c1", "d1"],
  seesAllCycleDomains: (r) => ["u1", "c1", r],
  hasHiringAccess: () => ["u1"],
  canGrantRoles: () => ["u1"],
  isOfferingManager: () => ["u1", "o1"],
  isOfferingInstructor: () => ["u1", "o1"],
  isCurrentTermInstructor: (r) => ["u1", r],
  ledDomainIds: () => ["u1"],
};

const CASES = Object.entries(ELEVATED_ROLE_HELPERS).flatMap(([module, names]) =>
  names.map((name) => [name, module as keyof typeof ELEVATED_ROLE_HELPERS] as const),
);

const granted = (value: unknown) => (Array.isArray(value) ? value.length > 0 : value === true);

describe("elevated role helpers", () => {
  it.each(CASES)("%s reads false without elevated roles, whatever the data says", async (name, module) => {
    process.env.ADMIN_USER_IDS = "u1";
    const helper = (await MODULES[module]())[name] as Helper;
    expect(typeof helper).toBe("function");
    const request = new Request("http://localhost/api/v1/tools");
    const args = ARGS[name](request);

    expect(granted(await helper(...args))).toBe(true);
    const withheld = await runWithoutElevatedRoles(() => helper(...args));
    expect(Array.isArray(withheld) ? withheld : [withheld]).toEqual(Array.isArray(withheld) ? [] : [false]);
    expect(granted(await helper(...args))).toBe(true);
  });

  it("getUserRoles keeps membership and drops every elevated flag", async () => {
    process.env.ADMIN_USER_IDS = "u1";
    const request = new Request("http://localhost/api/v1/tools");
    expect(await getUserRoles("u1", request)).toEqual({
      isLabMember: true,
      isCurrentMember: true,
      isCore: true,
      isAdmin: true,
      isDomainLead: true,
      isInstructor: true,
      isInterviewer: true,
      hasAlumniView: false,
      isStaff: true,
      canViewForms: true,
      canViewStaffing: true,
    });
    expect(await runWithoutElevatedRoles(() => getUserRoles("u1", request))).toEqual({
      isLabMember: true,
      isCurrentMember: true,
      isCore: false,
      isAdmin: false,
      isDomainLead: false,
      isInstructor: false,
      isInterviewer: false,
      hasAlumniView: false,
      isStaff: false,
      canViewForms: false,
      canViewStaffing: false,
    });
  });

  it.each(MEMBER_LEVEL_ROLE_HELPERS.map((n) => [n]))("%s still answers for a member-only caller", async (name) => {
    const roles = (await import("~/lib/roles")) as unknown as Record<string, Helper>;
    const args = name === "isProjectMember" ? ["u1", "p1"] : name === "isCoreCycle" ? ["c1"] : ["u1"];
    const expected = await roles[name](...args);
    expect(await runWithoutElevatedRoles(() => roles[name](...args))).toBe(expected);
    if (name !== "isCoreCycle") expect(expected).toBe(true);
  });
});

describe("the helper lists", () => {
  it("classify every exported is*, can* and has* helper in roles.ts", () => {
    const source = readFileSync(path.resolve(__dirname, "../roles.ts"), "utf8");
    const exported = [...source.matchAll(/^export (?:async )?function ((?:is|can|has)[A-Z]\w*)/gm)].map((m) => m[1]);
    expect(exported.length).toBeGreaterThan(10);
    const classified = new Set<string>([...ELEVATED_ROLE_HELPERS["~/lib/roles"], ...MEMBER_LEVEL_ROLE_HELPERS]);
    expect(exported.filter((name) => !classified.has(name))).toEqual([]);
  });

  it("name only helpers that exist, each once, with a call in this test", async () => {
    const roles = await import("~/lib/roles");
    for (const name of MEMBER_LEVEL_ROLE_HELPERS) expect(typeof (roles as Record<string, unknown>)[name]).toBe("function");
    const names = CASES.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => !ARGS[n])).toEqual([]);
    expect(names.filter((n) => (MEMBER_LEVEL_ROLE_HELPERS as readonly string[]).includes(n))).toEqual([]);
  });
});
