import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../partner-application-create.server", () => ({ insertPartnerApplication: vi.fn() }));
vi.mock("../partner-activity.server", () => ({ logPartnerActivity: vi.fn(), setApplicationStage: vi.fn() }));
vi.mock("../partner-notify.server", () => ({ notifyPartners: vi.fn() }));
vi.mock("~/projects/lib/project-settings.server", () => ({ updateProjectSettings: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { updateProjectSettings } from "~/projects/lib/project-settings.server";
import { insertPartnerApplication } from "../partner-application-create.server";
import { notifyPartners } from "../partner-notify.server";
import { reopenProjectFromApplication, startProjectReturn } from "../partner-returns.server";

const db = prisma as any;
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.project = {
    findUnique: vi.fn().mockResolvedValue({
      id: "p1",
      name: "Alpha",
      iconEmoji: null,
      projectTerms: [{ termId: "t26f", term: { sortKey: 20264 } }],
      partners: [{ partnerOrg: { id: "o1", primaryContactId: "m1", memberships: [{ id: "m1", contactId: "c1" }] } }],
    }),
  };
  db.partnerApplication = {
    findFirst: vi.fn().mockResolvedValue(null),
    aggregate: vi.fn().mockResolvedValue({ _min: { position: 1 } }),
  };
  db.projectRoleRequest = { groupBy: vi.fn().mockResolvedValue([]) };
  vi.mocked(insertPartnerApplication).mockResolvedValue({ id: "app-1" } as never);
});

describe("startProjectReturn", () => {
  it("emits project.return.started on the new application inside the transaction, then notifies", async () => {
    const result = await startProjectReturn({ projectId: "p1", targetTermIds: ["t27w", "t27w"], actorUserId: "u1", request });
    expect(result).toEqual({ ok: true, applicationId: "app-1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.return.started",
      entityId: "app-1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", targetTermIds: ["t27w"] },
      request,
    });
    expect(vi.mocked(notifyPartners).mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(emit).mock.invocationCallOrder[0]!);
  });

  it("emits nothing when the application insert throws", async () => {
    vi.mocked(insertPartnerApplication).mockRejectedValue(new Error("boom"));
    await expect(startProjectReturn({ projectId: "p1", targetTermIds: ["t27w"], actorUserId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyPartners).not.toHaveBeenCalled();
  });

  it("emits nothing when the return is refused", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "open" });
    expect(await startProjectReturn({ projectId: "p1", targetTermIds: ["t27w"], actorUserId: "u1" })).toEqual({
      ok: false,
      error: "already-open",
    });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("reopenProjectFromApplication", () => {
  it("reactivates the project through the project settings owner on the same tx", async () => {
    const tx = {
      projectTerm: { upsert: vi.fn() },
      projectRoleRequest: { count: vi.fn().mockResolvedValue(1), createMany: vi.fn() },
      projectTermStatus: { upsert: vi.fn() },
      projectPartner: { upsert: vi.fn() },
      planningNote: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    await reopenProjectFromApplication(tx as never, {
      app: { id: "app-1", continuesProjectId: "p1", partnerOrgId: "o1", piUserId: null, targetTermIds: ["t27w"], domains: [] },
      actorUserId: "u1",
      request,
    });
    expect(updateProjectSettings).toHaveBeenCalledWith(
      { projectId: "p1", actorId: "u1", isCore: true, patch: { status: "Active" }, request },
      tx,
    );
  });
});
