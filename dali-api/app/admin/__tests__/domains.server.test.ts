import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/groups.server", () => ({ ensureDomainGroup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { ensureDomainGroup } from "~/lib/groups.server";
import { createDomain, deleteDomain } from "../lib/domains.server";
import { addDomainLead, removeDomainLead } from "../lib/domain-leads.server";

const db = prisma as any;
const request = new Request("http://x");
const actor = { kind: "member", userId: "admin" };

const ZERO = {
  challengeVersions: 0, applicationCycles: 0, domainLeadAssignments: 0, cycleReviewers: 0, cycleInterviewers: 0,
  delibsSessions: 0, eligibilities: 0, projectAssignments: 0, projects: 0, projectScopes: 0, projectRoleRequests: 0,
  partnerApplicationDomains: 0, tasks: 0, mentorshipPairs: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.domain = {
    create: vi.fn(async ({ data }: any) => ({ id: "d1", ...data })),
    findUnique: vi.fn(),
    delete: vi.fn().mockResolvedValue({}),
  };
  db.domainLeadAssignment = {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn().mockResolvedValue({ id: "dla1" }),
    delete: vi.fn().mockResolvedValue({ userId: "u1", domainId: "d1", termId: "t1" }),
  };
});

describe("createDomain", () => {
  it("derives the code, emits domain.created and then ensures the domain group", async () => {
    const out = await createDomain({ name: "Design Lab!", actorId: "admin", request });
    expect(db.domain.create).toHaveBeenCalledWith({ data: { name: "Design Lab!", code: "DesignLab", displayName: "Design Lab!" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "domain.created",
      entityId: "d1",
      actor,
      data: { code: "DesignLab" },
      auditMetadata: { name: "Design Lab!", code: "DesignLab" },
      request,
    });
    expect(ensureDomainGroup).toHaveBeenCalledWith("d1", "Design Lab!");
    expect(out.id).toBe("d1");
  });

  it("emits nothing and skips the group when the write throws", async () => {
    db.domain.create.mockRejectedValue(new Error("boom"));
    await expect(createDomain({ name: "X", actorId: "admin" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(ensureDomainGroup).not.toHaveBeenCalled();
  });
});

describe("deleteDomain", () => {
  it("deletes an unused domain and emits domain.deleted", async () => {
    db.domain.findUnique.mockResolvedValue({ name: "Dev", code: "Dev", _count: ZERO });
    expect(await deleteDomain({ domainId: "d1", actorId: "admin", request })).toEqual({ kind: "ok", name: "Dev", code: "Dev" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "domain.deleted",
      entityId: "d1",
      actor,
      data: {},
      auditMetadata: { name: "Dev", code: "Dev" },
      request,
    });
  });

  it("reports not-found without writing or emitting", async () => {
    db.domain.findUnique.mockResolvedValue(null);
    expect(await deleteDomain({ domainId: "d1", actorId: "admin" })).toEqual({ kind: "not-found" });
    expect(db.domain.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses a domain in use", async () => {
    db.domain.findUnique.mockResolvedValue({ name: "Dev", code: "Dev", _count: { ...ZERO, projects: 2 } });
    const out = await deleteDomain({ domainId: "d1", actorId: "admin" });
    expect(out.kind).toBe("in-use");
    expect(db.domain.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("addDomainLead", () => {
  const args = { userId: "u1", domainId: "d1", termId: "t1", actorId: "admin", request };

  it("upserts and emits domain.lead.assigned for a new lead", async () => {
    const out = await addDomainLead(args);
    expect(db.domainLeadAssignment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_domainId_termId: { userId: "u1", domainId: "d1", termId: "t1" } },
        update: {},
      }),
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "domain.lead.assigned",
      entityId: "dla1",
      actor,
      data: { userId: "u1", domainId: "d1", termId: "t1" },
      request,
      auditTargetId: "u1",
    });
    expect(out).toEqual({ id: "dla1" });
  });

  it("emits nothing when the lead already exists", async () => {
    db.domainLeadAssignment.findUnique.mockResolvedValue({ id: "dla1" });
    await addDomainLead(args);
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { ...db };
    await addDomainLead(args, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("removeDomainLead", () => {
  it("deletes and emits domain.lead.removed with the removed assignment's ids", async () => {
    await removeDomainLead({ assignmentId: "dla1", actorId: "admin", request });
    expect(db.domainLeadAssignment.delete).toHaveBeenCalledWith({ where: { id: "dla1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "domain.lead.removed",
      entityId: "dla1",
      actor,
      data: { userId: "u1", domainId: "d1", termId: "t1" },
      request,
      auditTargetId: "u1",
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.domainLeadAssignment.delete.mockRejectedValue(new Error("missing"));
    await expect(removeDomainLead({ assignmentId: "x", actorId: "admin" })).rejects.toThrow("missing");
    expect(emit).not.toHaveBeenCalled();
  });
});
