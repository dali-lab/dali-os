import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/hiring/lib/continued-interest.server", () => ({
  reuseWaitlistedApplication: vi.fn(),
  stopUsingWaitlistedApplication: vi.fn(),
  listWaitlistedApplications: vi.fn(),
}));
vi.mock("~/hiring/lib/application-lock.server", () => ({
  closedDomainIdsForCycle: vi.fn(),
  closedDomainIdSet: vi.fn(),
  applicationLock: vi.fn(),
  frozenSelection: () => ({ frozenDaIds: new Set(), generalFrozen: false }),
}));
vi.mock("~/lib/submission-check", () => ({
  checkGitHubUrl: vi.fn(),
  checkFigmaUrl: vi.fn(),
  checkDriveUrl: vi.fn(),
}));
vi.mock("~/hiring/lib/application-status.server", () => ({ submitApplication: vi.fn() }));
vi.mock("~/hiring/lib/domain-application-write.server", () => ({ updateDomainApplications: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getActiveCycleById, getOpenCycles } from "~/hiring/lib/cycles";
import { closedDomainIdsForCycle } from "~/hiring/lib/application-lock.server";
import { checkGitHubUrl } from "~/lib/submission-check";
import { submitApplication } from "~/hiring/lib/application-status.server";
import { runPortalApplyAction } from "../portal-apply-actions.server";
import { loadPortalApply } from "../portal-apply.server";

const db = prisma as any;
const OPEN = {
  id: "cycle-1",
  name: "Winter",
  applicants: "Students",
  currentStatus: "Open",
  hasChallenges: false,
  startTermIds: [],
  applicationFormId: "form-1",
};

function post(fields: Record<string, string>) {
  return new Request("http://localhost/portal/apply", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

function submitPost(extra: Record<string, string> = {}) {
  return post({
    intent: "submit",
    applicationId: "app-1",
    answers: JSON.stringify({ repo: "https://github.com/ada/private" }),
    domainAnswers: "[]",
    selectedDomainIds: JSON.stringify(["dom-1"]),
    urlQuestions: "[]",
    ...extra,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.application = {
    findFirst: vi.fn().mockResolvedValue({ id: "app-1", applicationCycleId: "cycle-1" }),
    findUnique: vi.fn().mockResolvedValue({
      applicationCycleId: "cycle-1",
      answers: {},
      applicationFormVersion: { questions: [] },
    }),
    update: vi.fn().mockResolvedValue({}),
    upsert: vi.fn().mockResolvedValue({ id: "app-1", answers: {}, domainApplications: [] }),
  };
  db.domainApplication = {
    findMany: vi.fn().mockResolvedValue([]),
    updateMany: vi.fn().mockResolvedValue({}),
  };
  db.domainApplicationCycle = { findMany: vi.fn().mockResolvedValue([{ domainId: "dom-1" }]) };
  db.formVersion = { findFirst: vi.fn().mockResolvedValue({ id: "fv-latest" }) };
  db.user = { findUnique: vi.fn().mockResolvedValue(null) };
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "user-1" } } as never);
  vi.mocked(getActiveCycleById).mockResolvedValue(OPEN as never);
  vi.mocked(closedDomainIdsForCycle).mockResolvedValue(new Set());
  vi.mocked(submitApplication).mockResolvedValue({ firstSubmission: false } as never);
});

describe("create-draft", () => {
  it("pins the cycle's latest application form version and ignores the posted one", async () => {
    await runPortalApplyAction(
      post({
        intent: "create-draft",
        cycleId: "cycle-1",
        applicationFormVersionId: "fv-from-client",
        selectedDomains: JSON.stringify([{ domainId: "dom-1", challengeVersionId: "" }]),
      }),
    );
    expect(db.formVersion.findFirst).toHaveBeenCalledWith({
      where: { formId: "form-1" },
      orderBy: { versionNumber: "desc" },
      select: { id: true },
    });
    expect(db.application.upsert.mock.calls[0][0].create.applicationFormVersionId).toBe("fv-latest");
  });

  it("pins nothing when the cycle has no application form", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({ ...OPEN, applicationFormId: null } as never);
    await runPortalApplyAction(
      post({
        intent: "create-draft",
        cycleId: "cycle-1",
        applicationFormVersionId: "fv-from-client",
        selectedDomains: "[]",
      }),
    );
    expect(db.formVersion.findFirst).not.toHaveBeenCalled();
    expect(db.application.upsert.mock.calls[0][0].create.applicationFormVersionId).toBeNull();
  });
});

describe("submit", () => {
  const da = (over: Record<string, unknown> = {}) => ({
    id: "da-1",
    domainId: "dom-1",
    selected: true,
    submittedAt: null,
    answers: {},
    continuedFromId: null,
    challengeFormVersion: null,
    ...over,
  });

  it("returns link warnings before writing anything", async () => {
    db.domainApplication.findMany.mockResolvedValue([da()]);
    vi.mocked(checkGitHubUrl).mockResolvedValue({ status: "private", url: "x", message: "Looks private" } as never);
    const res = await runPortalApplyAction(
      submitPost({
        urlQuestions: JSON.stringify([{ key: "repo", url: "https://github.com/ada/private", type: "github_url" }]),
      }),
    );
    expect(res).toEqual({ urlWarnings: { repo: expect.objectContaining({ message: "Looks private" }) } });
    expect(db.application.update).not.toHaveBeenCalled();
    expect(db.domainApplication.updateMany).not.toHaveBeenCalled();
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("keeps the original submission time on a domain already submitted", async () => {
    db.domainApplication.findMany.mockResolvedValue([
      da({ submittedAt: new Date("2026-10-01T12:00:00Z") }),
      da({ id: "da-2", domainId: "dom-2" }),
    ]);
    db.domainApplicationCycle.findMany.mockResolvedValue([{ domainId: "dom-1" }, { domainId: "dom-2" }]);
    const res = (await runPortalApplyAction(
      submitPost({ selectedDomainIds: JSON.stringify(["dom-1", "dom-2"]) }),
    )) as Response;
    expect(res.status).toBe(302);
    const stamps = db.domainApplication.updateMany.mock.calls
      .map((c: any[]) => c[0])
      .filter((arg: any) => arg.data.submittedAt);
    expect(stamps).toEqual([{ where: { id: { in: ["da-2"] } }, data: { submittedAt: expect.any(Date) } }]);
  });

  it("stamps nothing when every selected domain was already submitted", async () => {
    db.domainApplication.findMany.mockResolvedValue([da({ submittedAt: new Date("2026-10-01T12:00:00Z") })]);
    await runPortalApplyAction(submitPost());
    expect(
      db.domainApplication.updateMany.mock.calls.some((c: any[]) => c[0].data.submittedAt),
    ).toBe(false);
    expect(submitApplication).toHaveBeenCalled();
  });
});

describe("loadPortalApply for a cycle that isn't open", () => {
  const req = new Request("http://localhost/portal/apply/old");

  it("says the requested round is closed and lists the open one instead of switching to it", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({ ...OPEN, id: "old", name: "Fall", currentStatus: "UnderReview" } as never);
    vi.mocked(getOpenCycles).mockResolvedValue([{ id: "cycle-1", name: "Winter", closeDate: new Date("2027-01-10T04:59:00Z") }] as never);
    const data = (await loadPortalApply(req, "old")) as any;
    expect(data.kind).toBe("choose");
    expect(data.requested).toEqual({ name: "Fall" });
    expect(data.choose).toEqual([
      { id: "cycle-1", name: "Winter", closesOn: "Jan 9", href: expect.stringContaining("cycle-1") },
    ]);
  });

  it("names a completed round and shows the closed message rather than redirecting when nothing is open", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue(null);
    db.applicationCycle = {
      findUnique: vi.fn().mockResolvedValue({ name: "Fall", applicants: "Students", statusUpdates: [{ newStatus: "Completed" }] }),
    };
    vi.mocked(getOpenCycles).mockResolvedValue([] as never);
    const data = (await loadPortalApply(req, "old")) as any;
    expect(data).toMatchObject({ kind: "choose", requested: { name: "Fall" }, choose: [] });
  });

  it("does not name a cycle that isn't a student cycle or hasn't opened", async () => {
    vi.mocked(getOpenCycles).mockResolvedValue([] as never);
    vi.mocked(getActiveCycleById).mockResolvedValue({ ...OPEN, name: "Core", applicants: "Fellowship", currentStatus: "UnderReview" } as never);
    expect(((await loadPortalApply(req, "old")) as any).requested).toEqual({ name: null });
    vi.mocked(getActiveCycleById).mockResolvedValue(null);
    db.applicationCycle = {
      findUnique: vi.fn().mockResolvedValue({ name: "Secret", applicants: "Students", statusUpdates: [{ newStatus: "Draft" }] }),
    };
    expect(((await loadPortalApply(req, "draft")) as any).requested).toEqual({ name: null });
    db.applicationCycle.findUnique.mockResolvedValue(null);
    expect(((await loadPortalApply(req, "gone")) as any).requested).toEqual({ name: null });
  });
});
