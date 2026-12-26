import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/hiring/lib/continued-interest.server", () => ({
  reuseWaitlistedApplication: vi.fn(),
  stopUsingWaitlistedApplication: vi.fn(),
  listWaitlistedApplications: vi.fn(),
}));
vi.mock("~/hiring/lib/application-lock.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/application-lock.server")>()),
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
vi.mock("~/hiring/lib/application-status.server", () => ({ reopenApplication: vi.fn(), submitApplication: vi.fn() }));
vi.mock("~/hiring/lib/domain-application-write.server", () => ({ updateDomainApplications: vi.fn() }));
vi.mock("~/hiring/lib/latest-form-version.server", () => ({ syncApplicationToLatestForms: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getActiveCycleById, getOpenCycles } from "~/hiring/lib/cycles";
import { applicationLock, closedDomainIdsForCycle } from "~/hiring/lib/application-lock.server";
import { checkGitHubUrl } from "~/lib/submission-check";
import { reopenApplication, submitApplication } from "~/hiring/lib/application-status.server";
import { syncApplicationToLatestForms } from "~/hiring/lib/latest-form-version.server";
import { runPortalApplyAction, WITHDRAWN_MESSAGE } from "../portal-apply-actions.server";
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
  db.applicationStatusUpdate = { create: vi.fn().mockResolvedValue({}) };
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "user-1" } } as never);
  vi.mocked(getActiveCycleById).mockResolvedValue(OPEN as never);
  vi.mocked(closedDomainIdsForCycle).mockResolvedValue(new Set());
  vi.mocked(applicationLock).mockResolvedValue({ closedDomainIds: new Set(), frozenDaIds: new Set(), generalFrozen: false } as never);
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

  describe("one domain at a time", () => {
    const required = (key: string) => ({ questions: [{ key, type: "text", required: true, data: { label: key } }] });
    beforeEach(() => {
      db.domainApplicationCycle.findMany.mockResolvedValue([{ domainId: "dom-1" }, { domainId: "dom-2" }]);
      db.domainApplication.findMany.mockResolvedValue([
        da(),
        da({ id: "da-2", domainId: "dom-2", challengeFormVersion: required("folio") }),
      ]);
    });
    const both = { selectedDomainIds: JSON.stringify(["dom-1", "dom-2"]) };

    it("stamps only the domain sent and leaves the unfinished one a draft", async () => {
      const res = (await runPortalApplyAction(
        submitPost({ ...both, submitDomainIds: JSON.stringify(["dom-1"]) }),
      )) as Response;
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toContain("submitted=1");
      const stamps = db.domainApplication.updateMany.mock.calls
        .map((c: any[]) => c[0])
        .filter((arg: any) => arg.data.submittedAt);
      expect(stamps).toEqual([{ where: { id: { in: ["da-1"] } }, data: { submittedAt: expect.any(Date) } }]);
      expect(vi.mocked(submitApplication).mock.calls[0][0]).toMatchObject({ domainIds: ["dom-1"] });
    });

    it("refuses the unfinished domain itself, asked for or by default", async () => {
      for (const extra of [{ submitDomainIds: JSON.stringify(["dom-2"]) }, {}] as Record<string, string>[]) {
        const res = (await runPortalApplyAction(submitPost({ ...both, ...extra }))) as any;
        expect(res instanceof Response && res.status === 302).toBe(false);
      }
      expect(submitApplication).not.toHaveBeenCalled();
    });

    describe("with the other domain already submitted", () => {
      const send = (folio: string) =>
        runPortalApplyAction(
          submitPost({
            ...both,
            submitDomainIds: JSON.stringify(["dom-1"]),
            domainAnswers: JSON.stringify([{ domainApplicationId: "da-2", answers: { folio } }]),
          }),
        ) as Promise<any>;
      const submittedWith = (question: object) =>
        db.domainApplication.findMany.mockResolvedValue([
          da(),
          da({
            id: "da-2",
            domainId: "dom-2",
            submittedAt: new Date("2026-10-01T12:00:00Z"),
            answers: { folio: "https://ada.example" },
            challengeFormVersion: { questions: [question] },
          }),
        ]);

      it("refuses to blank its required answer, and saves nothing", async () => {
        submittedWith(required("folio").questions[0]);
        expect((await send("")).error).toContain("1 unanswered");
        expect(db.application.update).not.toHaveBeenCalled();
        expect(submitApplication).not.toHaveBeenCalled();
      });

      it("refuses an answer over its word limit", async () => {
        submittedWith({ key: "folio", type: "textarea", required: true, data: { label: "folio", maxWords: 1 } });
        expect(Object.keys((await send("two words")).wordCountErrors)).toEqual(["folio"]);
        expect(submitApplication).not.toHaveBeenCalled();
      });

      it("goes through while it is still complete", async () => {
        submittedWith(required("folio").questions[0]);
        expect((await send("Still here")).status).toBe(302);
      });
    });

    it("refuses to submit nothing", async () => {
      expect(await runPortalApplyAction(submitPost({ ...both, submitDomainIds: "[]" }))).toEqual({
        error: "Finish at least one domain to submit.",
      });
      expect(submitApplication).not.toHaveBeenCalled();
    });

    it("never sends a closed domain, even when asked", async () => {
      vi.mocked(applicationLock).mockResolvedValue({ closedDomainIds: new Set(["dom-1"]), frozenDaIds: new Set(["da-1"]), generalFrozen: false } as never);
      vi.mocked(closedDomainIdsForCycle).mockResolvedValue(new Set(["dom-1"]));
      await runPortalApplyAction(submitPost({ ...both, submitDomainIds: JSON.stringify(["dom-1"]) }));
      expect(submitApplication).not.toHaveBeenCalled();
    });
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

describe("withdrawn applications", () => {
  const withdrawnApp = { id: "app-1", applicationCycleId: "cycle-1", statusUpdates: [{ newStatus: "Withdrawn" }] };

  it.each([
    ["save-draft", { answers: "{}", domainAnswers: "[]" }],
    ["submit", {}],
    ["update-domains", { selectedDomains: "[]" }],
  ])("refuses %s until the applicant reopens", async (intent, extra) => {
    db.application.findFirst.mockResolvedValue(withdrawnApp);
    const res = (await runPortalApplyAction(post({ intent, applicationId: "app-1", ...extra }))) as Response;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: WITHDRAWN_MESSAGE });
    expect(db.application.update).not.toHaveBeenCalled();
    expect(syncApplicationToLatestForms).not.toHaveBeenCalled();
  });

  it("refuses to start or reuse into a withdrawn application", async () => {
    db.application.findFirst.mockResolvedValue({ statusUpdates: [{ newStatus: "Withdrawn" }] });
    const res = (await runPortalApplyAction(
      post({ intent: "create-draft", cycleId: "cycle-1", selectedDomains: "[]" }),
    )) as Response;
    expect(res.status).toBe(409);
    expect(db.application.upsert).not.toHaveBeenCalled();
  });

  it("reopens a withdrawn application as a draft, keeping its history", async () => {
    db.application.findFirst.mockResolvedValue(withdrawnApp);
    expect(await runPortalApplyAction(post({ intent: "reopen", applicationId: "app-1" }))).toEqual({ reopened: true });
    expect(reopenApplication).toHaveBeenCalledWith({ applicationId: "app-1", cycleId: "cycle-1", userId: "user-1" });
  });

  it("does not reopen an application that isn't withdrawn", async () => {
    db.application.findFirst.mockResolvedValue({ ...withdrawnApp, statusUpdates: [{ newStatus: "Submitted" }] });
    const res = (await runPortalApplyAction(post({ intent: "reopen", applicationId: "app-1" }))) as Response;
    expect(res.status).toBe(409);
    expect(reopenApplication).not.toHaveBeenCalled();
  });

  it("does not reopen once the cycle has closed", async () => {
    db.application.findFirst.mockResolvedValue(withdrawnApp);
    vi.mocked(getActiveCycleById).mockResolvedValue({ ...OPEN, currentStatus: "UnderReview" } as never);
    const res = (await runPortalApplyAction(post({ intent: "reopen", applicationId: "app-1" }))) as Response;
    expect(res.status).toBe(409);
    expect(reopenApplication).not.toHaveBeenCalled();
  });
});

describe("latest form versions", () => {
  it.each(["save-draft", "update-domains"])("moves the application to the latest forms before %s", async (intent) => {
    db.application.findUnique.mockResolvedValue({ id: "app-1", answers: {}, domainApplications: [] });
    await runPortalApplyAction(
      post({ intent, applicationId: "app-1", answers: "{}", domainAnswers: "[]", selectedDomains: "[]" }),
    );
    expect(syncApplicationToLatestForms).toHaveBeenCalledWith({
      applicationId: "app-1",
      cycle: OPEN,
      actorId: "user-1",
      request: expect.any(Request),
    });
  });

  it("moves to the latest forms before submit validates against them", async () => {
    db.domainApplication.findMany.mockResolvedValue([]);
    await runPortalApplyAction(submitPost({ selectedDomainIds: "[]" }));
    expect(vi.mocked(syncApplicationToLatestForms).mock.invocationCallOrder[0]).toBeLessThan(
      db.application.findUnique.mock.invocationCallOrder[0],
    );
  });

  it("does not touch versions to reopen or stop reusing", async () => {
    db.application.findFirst.mockResolvedValue({ id: "app-1", applicationCycleId: "cycle-1", statusUpdates: [{ newStatus: "Withdrawn" }] });
    await runPortalApplyAction(post({ intent: "reopen", applicationId: "app-1" }));
    expect(syncApplicationToLatestForms).not.toHaveBeenCalled();
  });
});
