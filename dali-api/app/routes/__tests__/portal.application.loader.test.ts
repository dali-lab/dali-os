import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn() }));
vi.mock("~/hiring/lib/application-reference-labels.server", () => ({
  applicationReferenceLabels: vi.fn(),
}));
vi.mock("~/hiring/lib/application-status.server", () => ({ withdrawApplication: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { withdrawApplication } from "~/hiring/lib/application-status.server";
import { action, loader } from "~/routes/portal.application";

const refQ = { key: "project", type: "reference", required: false, data: { label: "Project", referenceSource: "projects:all" } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getActiveCycleById).mockResolvedValue(null as never);
  (prisma as unknown as Record<string, unknown>).application = {
    findFirst: vi.fn().mockResolvedValue({
      applicationCycleId: "c1",
      applicationCycle: { name: "Winter 2027" },
      answers: { project: "p1" },
      statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2026-12-01") }],
      applicationFormVersion: { questions: [refQ] },
      domainApplications: [],
    }),
  };
  vi.mocked(applicationReferenceLabels).mockResolvedValue({ p1: "Atlas" });
});

describe("portal.application loader", () => {
  it("returns project and domain names for the applicant's reference answers", async () => {
    const data = (await loader({ request: new Request("http://localhost/portal/application") } as never)) as {
      referenceLabels: Record<string, string>;
    };
    expect(data.referenceLabels).toEqual({ p1: "Atlas" });
    expect(applicationReferenceLabels).toHaveBeenCalledWith(
      expect.objectContaining({ answers: { project: "p1" }, generalChallengeVersion: { questions: [refQ] } }),
    );
  });
});

describe("portal.application reopen availability", () => {
  it.each([
    [true, { id: "c1", currentStatus: "Open", applicants: "Students" }],
    [false, { id: "c1", currentStatus: "UnderReview", applicants: "Students" }],
    [false, null],
  ])("is %s for cycle %j", async (expected, cycle) => {
    vi.mocked(getActiveCycleById).mockResolvedValue(cycle as never);
    const data = (await loader({ request: new Request("http://localhost/portal/application") } as never)) as { canReopen: boolean };
    expect(data.canReopen).toBe(expected);
  });
});

describe("portal.application withdraw availability", () => {
  const da = (over: Record<string, unknown>) => ({
    id: "da",
    domain: { name: "Design" },
    answers: {},
    challengeFormVersion: null,
    closureReason: null,
    decisions: [],
    ...over,
  });
  const load = async (domainApplications: unknown[]) => {
    vi.mocked(getActiveCycleById).mockResolvedValue({ id: "c1" } as never);
    (prisma as any).application.findFirst.mockResolvedValue({
      applicationCycleId: "c1",
      applicationCycle: { name: "Winter 2027" },
      answers: {},
      statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2026-12-01") }],
      applicationFormVersion: { questions: [] },
      domainApplications,
    });
    return ((await loader({ request: new Request("http://localhost/portal/application") } as never)) as { canWithdraw: boolean })
      .canWithdraw;
  };

  it("offers withdraw while some domain has no released decision", async () => {
    expect(await load([da({ decisions: [{ id: "d" }] }), da({})])).toBe(true);
  });

  it("hides withdraw once every domain has a released decision or is closed", async () => {
    expect(await load([da({ decisions: [{ id: "d" }] }), da({ closureReason: "WithdrawnByApplicant" })])).toBe(false);
  });

  it("refuses a withdraw post once every domain is decided", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({ id: "c1" } as never);
    (prisma as any).application.findFirst.mockResolvedValue({
      id: "app1",
      statusUpdates: [{ newStatus: "Submitted" }],
      domainApplications: [{ closureReason: null, decisions: [{ id: "d" }] }],
    });
    const form = new FormData();
    form.set("intent", "withdraw");
    form.set("cycleId", "c1");
    const res = (await action({
      request: new Request("http://localhost/portal/application", { method: "POST", body: form }),
    } as never)) as Response;
    expect(res.status).toBe(400);
    expect(withdrawApplication).not.toHaveBeenCalled();
  });
});
