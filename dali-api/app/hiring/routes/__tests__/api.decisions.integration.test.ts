import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ userId: "", onAccept: vi.fn() }));
vi.mock("~/lib/auth", async (importOriginal) => {
  const auth = () => ({ ok: true, user: { sub: m.userId, type: "dali", email: "me@example.edu" } });
  return {
    ...(await importOriginal<typeof import("~/lib/auth")>()),
    requireAuth: async () => auth(),
    requireCoreOrDomainLead: async () => ({ ok: true, auth: auth() }),
    requireLabMemberSession: async () => ({ ok: true, auth: auth() }),
  };
});
vi.mock("~/lib/outbound.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/outbound.server")>()),
  drainNow: vi.fn(async () => undefined),
}));
vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  requireApiSignedOrForbidden: async () => null,
}));
vi.mock("~/hiring/lib/applicant-groups.server", async (importOriginal) => {
  const real = await importOriginal<typeof import("~/hiring/lib/applicant-groups.server")>();
  return {
    ...real,
    applicantGroup: (...args: Parameters<typeof real.applicantGroup>) => ({ ...real.applicantGroup(...args), onAccept: m.onAccept }),
  };
});

import { prisma } from "~/lib/db.server";
import { pendingForHiringLead } from "~/hiring/lib/decision-pills";
import { action as releaseAction } from "~/hiring/routes/api.decisions.$id.release";
import { action as finalizeAction } from "~/hiring/routes/api.decisions.$id.finalize";

type Action = (args: never) => Promise<Response>;
const post = (action: unknown, id: string) =>
  (action as Action)({ request: new Request("http://localhost/x", { method: "POST" }), params: { id }, context: {} } as never);
const release = (id: string) => post(releaseAction, id);
const finalize = (id: string) => post(finalizeAction, id);
const statuses = (responses: Response[]) => responses.map((r) => r.status).sort();

let ids: { admin: string; application: string; eng: string; design: string };

const decide = async (domainApplicationId: string, type: "Accepted" | "Rejected", stage: "Draft" | "Final") =>
  (await prisma.decision.create({ data: { domainApplicationId, type, stage, madeById: ids.admin } })).id;
let minute = 0;
const setStatus = (newStatus: "Submitted" | "Withdrawn" | "Draft") =>
  prisma.applicationStatusUpdate.create({
    data: { applicationId: ids.application, newStatus, userId: ids.admin, createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute++)) },
  });
const letters = () => prisma.outboundMessage.count({ where: { eventType: "hiring.decision.release" } });
const releasedRows = () => prisma.decision.count({ where: { stage: "Released" } });

beforeEach(async () => {
  m.onAccept.mockReset().mockResolvedValue({ auditMeta: {}, provision: null });
  const admin = await prisma.user.create({ data: { firstName: "Adair", lastName: "Person" } });
  await prisma.dALIMember.create({ data: { userId: admin.id } });
  await prisma.adminMembership.create({ data: { userId: admin.id } });
  m.userId = admin.id;
  const applicant = await prisma.user.create({
    data: { firstName: "Alma", lastName: "Person", dartmouthEmail: "alma@example.edu" },
  });
  const eng = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
  const design = await prisma.domain.create({ data: { name: "Design", code: "des", displayName: "Design" } });
  const cycle = await prisma.applicationCycle.create({
    data: { name: "Fall hiring", statusUpdates: { create: { newStatus: "UnderReview", userId: admin.id } } },
  });
  const application = await prisma.application.create({
    data: { userId: applicant.id, applicationCycleId: cycle.id, answers: {} },
  });
  const da = async (domainId: string) =>
    (
      await prisma.domainApplication.create({
        data: { applicationId: application.id, domainId, answers: {}, selected: true, submittedAt: new Date() },
      })
    ).id;
  ids = { admin: admin.id, application: application.id, eng: await da(eng.id), design: await da(design.id) };
  await setStatus("Submitted");
  for (const type of ["Accepted", "Rejected"]) {
    await prisma.emailTemplate.create({
      data: { key: `hiring:decision:${type}`, subject: "Your application", body: "Hi {{firstName}} {{daliEmail}} {{tempPassword}}" },
    });
  }
});

describe("releasing a decision", () => {
  it("sends one letter and runs the accept effects once when it is released again", async () => {
    const id = await decide(ids.eng, "Accepted", "Final");
    expect((await release(id)).status).toBe(201);
    const again = await release(id);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ alreadyReleased: true });
    expect([await releasedRows(), await letters(), m.onAccept.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it("sends one letter and runs the accept effects once for two releases at the same time", async () => {
    const id = await decide(ids.eng, "Accepted", "Final");
    expect(statuses(await Promise.all([release(id), release(id)]))).toEqual([201, 409]);
    expect([await releasedRows(), await letters(), m.onAccept.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it("sends one letter when an older race left two Final rows", async () => {
    const finals = [await decide(ids.eng, "Rejected", "Final"), await decide(ids.eng, "Rejected", "Final")];
    expect(statuses(await Promise.all(finals.map(release)))).toEqual([201, 409]);
    expect([await releasedRows(), await letters()]).toEqual([1, 1]);
  });

  it("queues the letter even when the accept effects fail", async () => {
    m.onAccept.mockRejectedValue(new Error("db hiccup"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await release(await decide(ids.eng, "Accepted", "Final"))).status).toBe(201);
    expect(await letters()).toBe(1);
    quiet.mockRestore();
  });

  it("doesn't deadlock when both of an applicant's domains are accepted at the same time", async () => {
    const finals = [await decide(ids.eng, "Accepted", "Final"), await decide(ids.design, "Accepted", "Final")];
    expect(statuses(await Promise.all(finals.map(release)))).toEqual([201, 201]);
  });
});

describe("finalizing a decision", () => {
  it("writes one Final for two at the same time", async () => {
    const id = await decide(ids.eng, "Accepted", "Draft");
    expect(statuses(await Promise.all([finalize(id), finalize(id)]))).toEqual([201, 409]);
    expect(await prisma.decision.count({ where: { stage: "Final" } })).toBe(1);
    expect(await (await finalize(id)).json()).toMatchObject({ alreadyFinalized: true });
  });
});

describe("an applicant whose decision changed before it went out", () => {
  const latest = async () => {
    const rows = await prisma.decision.findMany({ where: { domainApplicationId: ids.eng } });
    return pendingForHiringLead(rows).map((d) => [d.type, d.stage]);
  };
  const finalOf = async (id: string) => ((await (await finalize(id)).json()) as { id: string }).id;

  it("gets only the newest one, and the older one can't be finalized or released", async () => {
    const rejectDraft = await decide(ids.eng, "Rejected", "Draft");
    const rejectFinal = await finalOf(rejectDraft);
    const acceptDraft = await decide(ids.eng, "Accepted", "Draft");
    expect(await latest()).toEqual([["Accepted", "Draft"]]);

    const refused = await release(rejectFinal);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toMatch(/newer decision replaced this one/i);

    expect((await release(await finalOf(acceptDraft))).status).toBe(201);
    const after = await release(rejectFinal);
    expect(after.status).toBe(409);
    expect((await after.json()).error).toMatch(/acceptance was already released/i);
    expect(await latest()).toEqual([]);
    expect([await releasedRows(), await letters()]).toEqual([1, 1]);
  });

  it("refuses to finalize the older draft", async () => {
    const older = await decide(ids.eng, "Rejected", "Draft");
    await decide(ids.eng, "Accepted", "Draft");
    expect((await finalize(older)).status).toBe(409);
    expect(await prisma.decision.count({ where: { stage: "Final" } })).toBe(0);
  });

  it("gets one letter when a rejection and an acceptance are released at the same time", async () => {
    const finals = [await decide(ids.eng, "Rejected", "Final"), await decide(ids.eng, "Accepted", "Final")];
    expect(statuses(await Promise.all(finals.map(release)))).toEqual([201, 409]);
    expect(await prisma.decision.findMany({ where: { stage: "Released" }, select: { type: true } })).toEqual([{ type: "Accepted" }]);
    expect(await letters()).toBe(1);
  });

  it("can't be accepted after a released rejection", async () => {
    expect((await release(await decide(ids.eng, "Rejected", "Final"))).status).toBe(201);
    const late = await decide(ids.eng, "Accepted", "Draft");
    const refused = await finalize(late);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toMatch(/rejection was already released/i);
    expect(await latest()).toEqual([]);
  });

  it("can still be decided in the other domain", async () => {
    expect((await release(await decide(ids.eng, "Rejected", "Final"))).status).toBe(201);
    expect((await release(await decide(ids.design, "Accepted", "Final"))).status).toBe(201);
  });
});

describe("an applicant who withdrew the whole application", () => {
  it.each([
    ["withdrawn", ["Withdrawn"] as const],
    ["reopened, not sent again", ["Withdrawn", "Draft"] as const],
  ])("%s: nothing is finalized, released or sent", async (_name, updates) => {
    const draft = await decide(ids.eng, "Accepted", "Draft");
    const final = await decide(ids.design, "Accepted", "Final");
    for (const status of updates) await setStatus(status);
    expect((await finalize(draft)).status).toBe(409);
    expect((await release(final)).status).toBe(409);
    expect([await releasedRows(), await letters(), m.onAccept.mock.calls.length]).toEqual([0, 0, 0]);
  });

  it("sent again: finalized and released as usual", async () => {
    const draft = await decide(ids.eng, "Accepted", "Draft");
    for (const status of ["Withdrawn", "Draft", "Submitted"] as const) await setStatus(status);
    const final = await (await finalize(draft)).json();
    expect((await release(final.id)).status).toBe(201);
    expect(await letters()).toBe(1);
  });
});
