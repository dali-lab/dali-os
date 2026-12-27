import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { project: { findUnique: vi.fn() }, partnerApplication: { updateMany: vi.fn() } },
}));
vi.mock("~/projects/lib/project-settings.server", () => ({ updateProjectSettings: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/partners/lib/partner-renewals.server", () => ({ setTermPi: vi.fn(), setMaintenancePlan: vi.fn() }));
vi.mock("~/partners/lib/planning-spots.server", () => ({ setTermSpots: vi.fn(), setApplicationSpots: vi.fn() }));
vi.mock("~/partners/lib/planning-notes.server", () => ({ PLANNING_NOTE_MAX: 5000, setPlanningNote: vi.fn() }));
vi.mock("~/partners/lib/partner-application-update.server", () => ({ updatePartnerApplication: vi.fn() }));
vi.mock("~/partners/lib/partner-returns.server", () => ({ startProjectReturn: vi.fn() }));
vi.mock("~/partners/lib/planning-gap.server", () => ({ loadPlanningData: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { setMaintenancePlan, setTermPi } from "~/partners/lib/partner-renewals.server";
import { setApplicationSpots, setTermSpots } from "~/partners/lib/planning-spots.server";
import { setPlanningNote } from "~/partners/lib/planning-notes.server";
import { updateProjectSettings } from "~/projects/lib/project-settings.server";
import { updatePartnerApplication } from "~/partners/lib/partner-application-update.server";
import { startProjectReturn } from "~/partners/lib/partner-returns.server";
import { action } from "~/partners/routes/core.partners.planning";

async function post(body: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(body)) form.set(k, v);
  const request = new Request("http://localhost/core/partners/planning", { method: "POST", body: form });
  const res = (await action({ request, params: {}, context: {} } as never)) as Response;
  return { status: res.status, body: await res.json() };
}

const findProject = vi.mocked(prisma.project.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core-1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(setTermPi).mockResolvedValue(true);
  vi.mocked(setTermSpots).mockResolvedValue("ok");
  vi.mocked(setPlanningNote).mockResolvedValue("ok");
  findProject.mockResolvedValue({ id: "p1" } as never);
});

describe("planning action access", () => {
  it("rejects non-Core members for every intent without writing", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    for (const intent of ["pi", "spots", "description", "note"]) {
      const res = await post({
        intent,
        projectId: "p1",
        termId: "t1",
        roles: "[]",
        description: "x",
        ownerKind: "project",
        ownerId: "p1",
        body: "x",
      });
      expect(res.status).toBe(403);
    }
    expect(setTermPi).not.toHaveBeenCalled();
    expect(setTermSpots).not.toHaveBeenCalled();
    expect(updateProjectSettings).not.toHaveBeenCalled();
    expect(setPlanningNote).not.toHaveBeenCalled();
  });

  it("requires a project", async () => {
    expect((await post({ intent: "description", description: "x" })).status).toBe(400);
  });

  it("rejects an unknown intent", async () => {
    expect(await post({ intent: "delete", projectId: "p1", termId: "t1" })).toMatchObject({ status: 400 });
  });
});

describe("description intent", () => {
  it("saves the trimmed description", async () => {
    const res = await post({ intent: "description", projectId: "p1", description: "  A new blurb  " });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(updateProjectSettings).toHaveBeenCalledWith({
      projectId: "p1",
      actorId: "core-1",
      isCore: true,
      request: expect.any(Request),
      patch: { description: "A new blurb" },
    });
  });

  it("clears the description when it is left blank", async () => {
    await post({ intent: "description", projectId: "p1", description: "   " });
    expect(vi.mocked(updateProjectSettings).mock.calls[0]![0].patch).toEqual({ description: "" });
  });

  it("rejects a description over 5000 characters", async () => {
    const res = await post({ intent: "description", projectId: "p1", description: "x".repeat(5001) });
    expect(res.status).toBe(400);
    expect(updateProjectSettings).not.toHaveBeenCalled();
  });

  it("404s when the project is gone", async () => {
    findProject.mockResolvedValue(null);
    expect((await post({ intent: "description", projectId: "gone", description: "x" })).status).toBe(404);
    expect(updateProjectSettings).not.toHaveBeenCalled();
  });
});

describe("spots intent", () => {
  it("passes the parsed spots for the term to setTermSpots", async () => {
    const res = await post({
      intent: "spots",
      projectId: "p1",
      termId: "t1",
      roles: JSON.stringify([{ domainId: "eng", slots: 3 }, { domainId: "des", slots: 0 }]),
    });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(setTermSpots).toHaveBeenCalledWith(prisma, {
      projectId: "p1",
      termId: "t1",
      roles: [
        { domainId: "eng", slots: 3 },
        { domainId: "des", slots: 0 },
      ],
    });
  });

  it("requires a term", async () => {
    expect((await post({ intent: "spots", projectId: "p1", roles: "[]" })).status).toBe(400);
    expect(setTermSpots).not.toHaveBeenCalled();
  });

  it.each([
    ["not JSON", "{"],
    ["not a list", '{"domainId":"eng"}'],
    ["a missing domain", '[{"slots":1}]'],
    ["a negative count", '[{"domainId":"eng","slots":-1}]'],
    ["a non-number count", '[{"domainId":"eng","slots":"lots"}]'],
    ["an absurd count", '[{"domainId":"eng","slots":51}]'],
  ])("rejects spots with %s", async (_label, roles) => {
    const res = await post({ intent: "spots", projectId: "p1", termId: "t1", roles });
    expect(res.status).toBe(400);
    expect(setTermSpots).not.toHaveBeenCalled();
  });

  it("reports a domain that is no longer available", async () => {
    vi.mocked(setTermSpots).mockResolvedValue("unknown-domain");
    const res = await post({ intent: "spots", projectId: "p1", termId: "t1", roles: '[{"domainId":"x","slots":1}]' });
    expect(res).toMatchObject({ status: 400, body: { error: expect.stringContaining("domains") } });
  });

  it("reports a term the project is not on", async () => {
    vi.mocked(setTermSpots).mockResolvedValue("not-in-term");
    const res = await post({ intent: "spots", projectId: "p1", termId: "t9", roles: "[]" });
    expect(res).toMatchObject({ status: 400, body: { error: expect.stringContaining("not active") } });
  });
});

describe("pi intent", () => {
  it("still sets the PI for a term", async () => {
    const res = await post({ intent: "pi", projectId: "p1", termId: "t1", piUserId: "core-2" });
    expect(res.status).toBe(200);
    expect(setTermPi).toHaveBeenCalledWith({
      projectId: "p1",
      termId: "t1",
      piUserId: "core-2",
      actorId: "core-1",
      request: expect.any(Request),
    });
  });

  it("refuses a PI who is not Core", async () => {
    vi.mocked(isCore).mockImplementation(async (id: string) => id === "core-1");
    expect((await post({ intent: "pi", projectId: "p1", termId: "t1", piUserId: "member" })).status).toBe(400);
    expect(setTermPi).not.toHaveBeenCalled();
  });
});

describe("note intent", () => {
  it("saves a project note as the signed-in Core member", async () => {
    const res = await post({ intent: "note", ownerKind: "project", ownerId: "p1", body: "Waiting on budget" });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(setPlanningNote).toHaveBeenCalledWith(prisma, {
      owner: { projectId: "p1" },
      body: "Waiting on budget",
      userId: "core-1",
    });
  });

  it("saves an application note", async () => {
    await post({ intent: "note", ownerKind: "application", ownerId: "a1", body: "Call Tuesday" });
    expect(vi.mocked(setPlanningNote).mock.calls[0][1].owner).toEqual({ applicationId: "a1" });
  });

  it.each([
    ["no owner id", { ownerKind: "project", body: "x" }],
    ["an unknown owner kind", { ownerKind: "user", ownerId: "u1", body: "x" }],
  ])("rejects %s", async (_label, fields) => {
    expect((await post({ intent: "note", ...fields })).status).toBe(400);
    expect(setPlanningNote).not.toHaveBeenCalled();
  });

  it("rejects a note over 5000 characters", async () => {
    const res = await post({ intent: "note", ownerKind: "project", ownerId: "p1", body: "x".repeat(5001) });
    expect(res.status).toBe(400);
    expect(setPlanningNote).not.toHaveBeenCalled();
  });

  it("404s when the application is gone", async () => {
    vi.mocked(setPlanningNote).mockResolvedValue("not-found");
    const res = await post({ intent: "note", ownerKind: "application", ownerId: "gone", body: "x" });
    expect(res).toMatchObject({ status: 404, body: { error: expect.stringContaining("application") } });
  });
});

describe("start-return intent", () => {
  async function postReturn(termIds: string[]) {
    const form = new FormData();
    form.set("intent", "start-return");
    form.set("projectId", "proj-old");
    for (const id of termIds) form.append("targetTermId", id);
    const request = new Request("http://localhost/core/partners/planning", { method: "POST", body: form });
    const res = (await action({ request, params: {}, context: {} } as never)) as Response;
    return { status: res.status, body: await res.json() };
  }

  it("starts a return for every picked term and returns the new application", async () => {
    vi.mocked(startProjectReturn).mockResolvedValue({ ok: true, applicationId: "app-9" });
    expect(await postReturn(["t27w", "t27s"])).toEqual({ status: 200, body: { ok: true, applicationId: "app-9" } });
    expect(startProjectReturn).toHaveBeenCalledWith({
      projectId: "proj-old",
      targetTermIds: ["t27w", "t27s"],
      actorUserId: "core-1",
    });
  });

  it.each([
    ["not-found", 404, "no longer exists"],
    ["no-terms", 400, "Pick at least one term"],
    ["no-contact", 400, "no partner contact"],
    ["already-open", 400, "already has an open return"],
  ] as const)("explains %s", async (error, status, text) => {
    vi.mocked(startProjectReturn).mockResolvedValue({ ok: false, error });
    const res = await postReturn(["t27w"]);
    expect(res.status).toBe(status);
    expect(res.body.error).toContain(text);
  });

  it("is Core-only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await postReturn(["t27w"])).status).toBe(403);
    expect(startProjectReturn).not.toHaveBeenCalled();
  });
});

describe("application intents", () => {
  const appUpdate = vi.mocked(updatePartnerApplication);
  const actor = { actorUserId: "core-1", request: expect.any(Request) };

  beforeEach(() => {
    appUpdate.mockResolvedValue(true);
    vi.mocked(setApplicationSpots).mockResolvedValue("ok");
  });

  it("saves a trimmed summary, or clears it when blank", async () => {
    expect(await post({ intent: "application-summary", applicationId: "a1", summary: "  A kiosk  " })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(appUpdate).toHaveBeenCalledWith("a1", { summary: "A kiosk" }, actor);
    await post({ intent: "application-summary", applicationId: "a1", summary: " " });
    expect(appUpdate).toHaveBeenLastCalledWith("a1", { summary: null }, actor);
  });

  it("rejects a summary over 5000 characters", async () => {
    expect((await post({ intent: "application-summary", applicationId: "a1", summary: "x".repeat(5001) })).status).toBe(400);
    expect(appUpdate).not.toHaveBeenCalled();
  });

  it("sets and clears the application PI", async () => {
    await post({ intent: "application-pi", applicationId: "a1", piUserId: "core-2" });
    expect(appUpdate).toHaveBeenCalledWith("a1", { piUserId: "core-2" }, actor);
    await post({ intent: "application-pi", applicationId: "a1", piUserId: "" });
    expect(appUpdate).toHaveBeenLastCalledWith("a1", { piUserId: null }, actor);
  });

  it("refuses a PI who is not Core", async () => {
    vi.mocked(isCore).mockImplementation(async (id: string) => id === "core-1");
    expect((await post({ intent: "application-pi", applicationId: "a1", piUserId: "member" })).status).toBe(400);
    expect(appUpdate).not.toHaveBeenCalled();
  });

  it("404s an application that is gone", async () => {
    appUpdate.mockResolvedValue(false);
    expect((await post({ intent: "application-summary", applicationId: "gone", summary: "x" })).status).toBe(404);
    expect((await post({ intent: "application-pi", applicationId: "gone", piUserId: "" })).status).toBe(404);
    vi.mocked(setApplicationSpots).mockResolvedValue("not-found");
    expect((await post({ intent: "application-spots", applicationId: "gone", roles: "[]" })).status).toBe(404);
  });

  it("saves expected spots per domain", async () => {
    const res = await post({
      intent: "application-spots",
      applicationId: "a1",
      roles: JSON.stringify([{ domainId: "eng", slots: 2 }]),
    });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(setApplicationSpots).toHaveBeenCalledWith(prisma, {
      applicationId: "a1",
      roles: [{ domainId: "eng", slots: 2 }],
      actorId: expect.any(String),
      request: expect.any(Request),
    });
  });

  it("rejects unreadable spots and unavailable domains", async () => {
    expect((await post({ intent: "application-spots", applicationId: "a1", roles: "{" })).status).toBe(400);
    vi.mocked(setApplicationSpots).mockResolvedValue("unknown-domain");
    expect((await post({ intent: "application-spots", applicationId: "a1", roles: "[]" })).status).toBe(400);
  });

  it("requires an application id", async () => {
    expect((await post({ intent: "application-pi", piUserId: "" })).status).toBe(400);
  });

  it("is Core-only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    for (const intent of ["application-summary", "application-pi", "application-spots"]) {
      expect((await post({ intent, applicationId: "a1", summary: "x", piUserId: "", roles: "[]" })).status).toBe(403);
    }
    expect(appUpdate).not.toHaveBeenCalled();
    expect(setApplicationSpots).not.toHaveBeenCalled();
  });
});

describe("maintenance-plan intent", () => {
  it("switches the project's maintenance tier", async () => {
    vi.mocked(setMaintenancePlan).mockResolvedValue("ok");
    expect(await post({ intent: "maintenance-plan", projectId: "p1", plan: "Medium" })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(setMaintenancePlan).toHaveBeenCalledWith(prisma, {
      projectId: "p1",
      plan: "Medium",
      actorId: expect.any(String),
      request: expect.any(Request),
    });
  });

  it("rejects an unknown tier and a project not on a plan", async () => {
    expect((await post({ intent: "maintenance-plan", projectId: "p1", plan: "Heavy" })).status).toBe(400);
    expect(setMaintenancePlan).not.toHaveBeenCalled();
    vi.mocked(setMaintenancePlan).mockResolvedValue("not-on-plan");
    expect((await post({ intent: "maintenance-plan", projectId: "p1", plan: "Mild" })).status).toBe(400);
  });

  it("is Core-only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await post({ intent: "maintenance-plan", projectId: "p1", plan: "Mild" })).status).toBe(403);
    expect(setMaintenancePlan).not.toHaveBeenCalled();
  });
});
