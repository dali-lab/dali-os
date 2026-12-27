import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ getActiveCycleById: vi.fn() }));
vi.mock("~/hiring/lib/application-status.server", () => ({ withdrawApplication: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { withdrawApplication } from "~/hiring/lib/application-status.server";
import { withdrawDomainApplication } from "~/hiring/lib/domain-withdraw.server";

const db = prisma as any;

function daRow(over: Record<string, unknown> = {}, app: Record<string, unknown> = {}) {
  return {
    id: "da1",
    selected: true,
    submittedAt: new Date("2026-12-01"),
    closureReason: null,
    decisions: [],
    application: {
      id: "app1",
      userId: "u1",
      applicationCycleId: "c1",
      statusUpdates: [{ newStatus: "Submitted" }],
      domainApplications: [{ closureReason: null }],
      ...app,
    },
    ...over,
  };
}

const run = () => withdrawDomainApplication({ domainApplicationId: "da1", userId: "u1" });

beforeEach(() => {
  vi.clearAllMocks();
  db.domainApplication = {
    findUnique: vi.fn().mockResolvedValue(daRow()),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  vi.mocked(getActiveCycleById).mockResolvedValue({ id: "c1" } as never);
});

describe("withdrawDomainApplication", () => {
  it("closes just this domain when another domain is still in play", async () => {
    expect(await run()).toEqual({ ok: true, scope: "domain" });
    expect(db.domainApplication.updateMany).toHaveBeenCalledWith({
      where: { id: "da1", closureReason: null },
      data: { closureReason: "WithdrawnByApplicant", closedAt: expect.any(Date) },
    });
    expect(withdrawApplication).not.toHaveBeenCalled();
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "application.domain-withdraw", userId: "u1", targetId: "app1" }),
    );
  });

  it("keeps the application when the other domains already have decisions or closures", async () => {
    db.domainApplication.findUnique.mockResolvedValue(
      daRow({}, { domainApplications: [{ closureReason: "AcceptedElsewhere" }] }),
    );
    expect(await run()).toEqual({ ok: true, scope: "domain" });
    expect(withdrawApplication).not.toHaveBeenCalled();
  });

  it.each([
    ["it is the only domain", []],
    ["every other domain was already withdrawn", [{ closureReason: "WithdrawnByApplicant" }]],
  ])("withdraws the whole application when %s", async (_l, others) => {
    db.domainApplication.findUnique.mockResolvedValue(daRow({}, { domainApplications: others }));
    expect(await run()).toEqual({ ok: true, scope: "application" });
    expect(withdrawApplication).toHaveBeenCalledWith({ applicationId: "app1", cycleId: "c1", userId: "u1", request: undefined });
    expect(db.domainApplication.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["it doesn't exist", null, 404],
    ["it belongs to someone else", daRow({}, { userId: "u2" }), 404],
    ["it isn't selected", daRow({ selected: false }), 404],
    ["the application is withdrawn", daRow({}, { statusUpdates: [{ newStatus: "Submitted" }, { newStatus: "Withdrawn" }] }), 409],
    ["the application isn't submitted", daRow({}, { statusUpdates: [] }), 400],
    ["the domain wasn't submitted", daRow({ submittedAt: null }), 400],
    ["the domain is already closed", daRow({ closureReason: "AcceptedElsewhere" }), 409],
    ["a decision was released", daRow({ decisions: [{ id: "d1" }] }), 409],
  ])("refuses when %s", async (_l, row, status) => {
    db.domainApplication.findUnique.mockResolvedValue(row);
    expect(await run()).toMatchObject({ ok: false, status });
    expect(db.domainApplication.updateMany).not.toHaveBeenCalled();
    expect(withdrawApplication).not.toHaveBeenCalled();
  });

  it.each([
    [["Submitted", "Withdrawn", "Draft", "Submitted"], { ok: true, scope: "domain" }],
    [["Submitted", "Withdrawn", "Draft"], { ok: false, status: 400 }],
  ])("after %j answers %j", async (statuses, expected) => {
    const statusUpdates = statuses.map((newStatus, i) => ({ newStatus, createdAt: new Date(Date.UTC(2026, 0, i + 1)) }));
    db.domainApplication.findUnique.mockResolvedValue(daRow({}, { statusUpdates }));
    expect(await run()).toMatchObject(expected);
  });

  it("refuses once the cycle is no longer active", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue(null);
    expect(await run()).toMatchObject({ ok: false, status: 400 });
    expect(db.domainApplication.updateMany).not.toHaveBeenCalled();
  });

  it("reports a race where the domain closed first", async () => {
    db.domainApplication.updateMany.mockResolvedValue({ count: 0 });
    expect(await run()).toMatchObject({ ok: false, status: 409 });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("only counts released decisions and other selected domains", async () => {
    await run();
    const q = db.domainApplication.findUnique.mock.calls[0][0];
    expect(q.select.decisions.where).toEqual({ stage: "Released" });
    expect(q.select.application.select.domainApplications.where).toEqual({ selected: true, id: { not: "da1" } });
  });
});
