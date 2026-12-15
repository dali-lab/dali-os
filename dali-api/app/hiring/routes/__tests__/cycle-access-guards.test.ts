import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const fns = new Map<string, any>();
  const results = new Map<string, unknown>();
  const fn = (key: string) => {
    if (!fns.has(key)) fns.set(key, vi.fn(async () => results.get(key) ?? null));
    return fns.get(key);
  };
  const prisma: any = new Proxy(
    {},
    {
      get: (_t, model: string) =>
        model === "$transaction"
          ? fn("$transaction")
          : new Proxy({}, { get: (_m, method: string) => fn(`${model}.${method}`) }),
    },
  );
  return { fns, results, prisma };
});

vi.mock("~/lib/db.server", () => ({ prisma: db.prisma, Prisma: {} }));

const AUTH = { ok: true, user: { sub: "actor", email: "a@x.com", type: "member" }, sessionId: "sid" };
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(async () => AUTH),
  requireCoreOrDomainLead: vi.fn(async () => ({ ok: true, auth: AUTH })),
  requireLabMemberSession: vi.fn(async () => ({ ok: true, auth: AUTH })),
  hasLabMemberRecord: vi.fn(async () => true),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/outbound.server");
vi.mock("~/lib/events/emit.server");
vi.mock("~/hiring/lib/confidentiality", () => ({ requireApiSignedOrForbidden: vi.fn(async () => null) }));
vi.mock("~/hiring/lib/cycle-access.server", () => ({
  requireCycleAccess: vi.fn(),
  canManageCycle: vi.fn(),
}));
vi.mock("~/hiring/lib/delibs.server");
vi.mock("~/hiring/lib/delibs-events.server");
vi.mock("~/hiring/lib/decisions.server");
vi.mock("~/hiring/lib/cycle-roster.server");
vi.mock("~/hiring/lib/cycle-domain.server");
vi.mock("~/hiring/lib/start-terms.server");
vi.mock("~/hiring/lib/reviews.server");
vi.mock("~/hiring/lib/post-cycle-accept.server");
vi.mock("~/hiring/lib/rubrics.server");
vi.mock("~/hiring/lib/interview-room-holds.server");
vi.mock("~/hiring/lib/interviews.server");
vi.mock("~/hiring/lib/interview-emails");
vi.mock("~/hiring/lib/interview-meet");
vi.mock("~/hiring/lib/interview-notifications");
vi.mock("~/hiring/lib/waitlist.server");
vi.mock("~/hiring/lib/hiring-emails.server");
vi.mock("~/hiring/lib/slot-mail.server");
vi.mock("~/hiring/lib/cycle-timeline.server", () => ({ loadCycleTimeline: vi.fn(async () => []) }));

import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import * as delibsLib from "~/hiring/lib/delibs.server";
import * as decisionsLib from "~/hiring/lib/decisions.server";
import * as rosterLib from "~/hiring/lib/cycle-roster.server";
import * as cycleDomainLib from "~/hiring/lib/cycle-domain.server";
import * as startTermsLib from "~/hiring/lib/start-terms.server";
import * as reviewsLib from "~/hiring/lib/reviews.server";
import * as postCycleLib from "~/hiring/lib/post-cycle-accept.server";
import * as rubricsLib from "~/hiring/lib/rubrics.server";
import * as interviewsLib from "~/hiring/lib/interviews.server";
import * as waitlistLib from "~/hiring/lib/waitlist.server";
import * as outboundLib from "~/lib/outbound.server";

import * as delibsOpen from "~/hiring/routes/api.cycles.$cycleId.delibs";
import * as delibsClose from "~/hiring/routes/api.delibs.$id";
import * as delibsMoves from "~/hiring/routes/api.delibs.$id.moves";
import * as finalize from "~/hiring/routes/api.decisions.$id.finalize";
import * as release from "~/hiring/routes/api.decisions.$id.release";
import * as startTerm from "~/hiring/routes/api.decisions.$id.start-term";
import * as reviewers from "~/hiring/routes/api.cycles.$cycleId.reviewers";
import * as reviewer from "~/hiring/routes/api.cycles.$cycleId.reviewers.$reviewerId";
import * as interviewers from "~/hiring/routes/api.cycles.$cycleId.interviewers";
import * as autoAssign from "~/hiring/routes/api.cycles.$cycleId.domains.$domainId.auto-assign";
import * as acceptAfterCycle from "~/hiring/routes/api.cycles.$cycleId.accept-after-cycle";
import * as interviewConfig from "~/hiring/routes/api.cycles.$cycleId.interview-config";
import * as assignReview from "~/hiring/routes/api.domain-applications.$id.reviews";
import * as reopenScheduling from "~/hiring/routes/api.domain-applications.$id.reopen-scheduling";
import * as resendInvite from "~/hiring/routes/api.domain-applications.$id.resend-invite";
import * as cancelInterview from "~/hiring/routes/api.interviews.$id.cancel";
import * as waitlistAccept from "~/hiring/routes/api.waitlist.$domainApplicationId.accept";
import * as waitlistRemove from "~/hiring/routes/api.waitlist.$domainApplicationId.remove";

const WRITE_LIBS = [
  delibsLib,
  decisionsLib,
  rosterLib,
  cycleDomainLib,
  startTermsLib,
  reviewsLib,
  postCycleLib,
  rubricsLib,
  interviewsLib,
  waitlistLib,
  outboundLib,
];

const CYCLE = "cycle-1";
const DOMAIN = "domain-1";
const SESSION = { applicationCycleId: CYCLE, domainId: DOMAIN, status: "Active", columnOrder: {} };
const DECISION = {
  id: "dec-1",
  stage: "Draft",
  domainApplicationId: "da-1",
  domainApplication: { domainId: DOMAIN, application: { userId: "applicant", applicationCycleId: CYCLE } },
};
const DOMAIN_APP = {
  id: "da-1",
  selected: true,
  domainId: DOMAIN,
  domain: { id: DOMAIN },
  application: { applicationCycleId: CYCLE, statusUpdates: [] },
  decisions: [],
  interviews: [],
};

type Handler = (args: any) => Promise<unknown>;
type Case = {
  name: string;
  handler: Handler;
  method?: string;
  params: Record<string, string>;
  body?: unknown;
  form?: Record<string, string>;
  rows?: Record<string, unknown>;
  expected: [cycleId: string, domainId?: string];
};

const CASES: Case[] = [
  {
    name: "open a deliberation",
    handler: delibsOpen.action,
    params: { cycleId: CYCLE },
    body: { domainId: DOMAIN, roundId: "delib-1" },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "close a deliberation",
    handler: delibsClose.action,
    params: { id: "session-1" },
    body: { intent: "close" },
    rows: { "delibsSession.findUnique": SESSION },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "move a deliberation card",
    handler: delibsMoves.action,
    params: { id: "session-1" },
    body: { cardId: "da-1", toColumn: "Accept" },
    rows: { "delibsSession.findUnique": SESSION },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "finalize a decision",
    handler: finalize.action,
    params: { id: "dec-1" },
    rows: { "decision.findUnique": DECISION },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "release a decision",
    handler: release.action,
    params: { id: "dec-1" },
    rows: { "decision.findUnique": { ...DECISION, stage: "Final" }, "domainApplication.findUnique": DOMAIN_APP },
    expected: [CYCLE],
  },
  {
    name: "set a start term on a decision",
    handler: startTerm.action,
    params: { id: "dec-1" },
    form: { termId: "term-1" },
    rows: { "decision.findUnique": DECISION },
    expected: [CYCLE],
  },
  {
    name: "add a reviewer",
    handler: reviewers.action,
    params: { cycleId: CYCLE },
    body: { userId: "actor", domainId: DOMAIN },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "move a reviewer to another domain",
    handler: reviewer.action,
    method: "PATCH",
    params: { cycleId: CYCLE, reviewerId: "cr-1" },
    body: { domainId: "domain-2" },
    rows: { "cycleReviewer.findFirst": { domainId: DOMAIN } },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "remove a reviewer",
    handler: reviewer.action,
    method: "DELETE",
    params: { cycleId: CYCLE, reviewerId: "cr-1" },
    rows: { "cycleReviewer.findFirst": { domainId: DOMAIN } },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "add an interviewer",
    handler: interviewers.action,
    params: { cycleId: CYCLE },
    body: { userId: "actor", domainId: DOMAIN },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "remove an interviewer",
    handler: interviewers.action,
    method: "DELETE",
    params: { cycleId: CYCLE },
    body: { interviewerId: "ci-1" },
    rows: { "cycleInterviewer.findFirst": { domainId: DOMAIN } },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "auto-assign reviewers",
    handler: autoAssign.action,
    params: { cycleId: CYCLE, domainId: DOMAIN },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "read the accept-after-cycle form",
    handler: acceptAfterCycle.loader,
    method: "GET",
    params: { cycleId: CYCLE },
    expected: [CYCLE],
  },
  {
    name: "accept after the cycle",
    handler: acceptAfterCycle.action,
    params: { cycleId: CYCLE },
    body: { email: "x@dartmouth.edu", domainId: DOMAIN },
    expected: [CYCLE],
  },
  {
    name: "save the interview settings",
    handler: interviewConfig.action,
    params: { cycleId: CYCLE },
    body: { slotDurationMinutes: 30 },
    expected: [CYCLE],
  },
  {
    name: "assign a reviewer to an application",
    handler: assignReview.action,
    params: { id: "da-1" },
    body: { cycleReviewerId: "cr-1" },
    rows: { "domainApplication.findUniqueOrThrow": DOMAIN_APP },
    expected: [CYCLE, DOMAIN],
  },
  {
    name: "reopen interview scheduling",
    handler: reopenScheduling.action,
    params: { id: "da-1" },
    rows: { "domainApplication.findUnique": DOMAIN_APP },
    expected: [CYCLE],
  },
  {
    name: "resend an interview invite",
    handler: resendInvite.action,
    params: { id: "da-1" },
    rows: { "domainApplication.findUnique": DOMAIN_APP },
    expected: [CYCLE],
  },
  {
    name: "cancel an interview",
    handler: cancelInterview.action,
    params: { id: "int-1" },
    rows: { "interview.findUnique": { id: "int-1", status: "Scheduled", applicationCycleId: CYCLE, assignments: [] } },
    expected: [CYCLE],
  },
  {
    name: "accept from the waitlist",
    handler: waitlistAccept.action,
    params: { domainApplicationId: "da-1" },
    rows: { "domainApplication.findUnique": DOMAIN_APP },
    expected: [CYCLE],
  },
  {
    name: "remove from the waitlist",
    handler: waitlistRemove.action,
    params: { domainApplicationId: "da-1" },
    rows: { "domainApplication.findUnique": DOMAIN_APP },
    expected: [CYCLE],
  },
];

function requestFor(c: Case): Request {
  const method = c.method ?? "POST";
  if (c.form) {
    return new Request("http://test.local/x", { method, body: new URLSearchParams(c.form) });
  }
  return new Request("http://test.local/x", {
    method,
    headers: c.body ? { "Content-Type": "application/json" } : undefined,
    body: c.body ? JSON.stringify(c.body) : undefined,
  });
}

function writesMade(): string[] {
  const prismaWrites = [...db.fns.entries()]
    .filter(([key, fn]) => /(\.(create|update|delete|upsert)|^\$transaction)/.test(key) && fn.mock.calls.length > 0)
    .map(([key]) => key);
  const libWrites = WRITE_LIBS.flatMap((lib) =>
    Object.entries(lib)
      .filter(([, fn]) => vi.isMockFunction(fn) && fn.mock.calls.length > 0)
      .map(([name]) => name),
  );
  return [...prismaWrites, ...libWrites];
}

beforeEach(() => {
  vi.clearAllMocks();
  db.results.clear();
});

describe("hiring writes are gated on access to the cycle", () => {
  it.each(CASES)("refuses to $name without access, and writes nothing", async (c) => {
    for (const [key, row] of Object.entries(c.rows ?? {})) db.results.set(key, row);
    vi.mocked(requireCycleAccess).mockResolvedValue(Response.json({ error: "Forbidden" }, { status: 403 }));

    const request = requestFor(c);
    const res = (await c.handler({ request, params: c.params, context: {} })) as Response;

    expect(res.status).toBe(403);
    expect(requireCycleAccess).toHaveBeenCalledTimes(1);
    const [, userId, cycleId, domainId] = vi.mocked(requireCycleAccess).mock.calls[0];
    expect(userId).toBe("actor");
    expect([cycleId, domainId ?? undefined]).toEqual([c.expected[0], c.expected[1]]);
    expect(writesMade()).toEqual([]);
  });

  it("checks the target domain too when a reviewer is moved", async () => {
    db.results.set("cycleReviewer.findFirst", { domainId: DOMAIN });
    vi.mocked(requireCycleAccess).mockImplementation(async (_req, _user, _cycle, domainId) =>
      domainId === DOMAIN ? null : Response.json({ error: "Forbidden" }, { status: 403 }),
    );

    const res = (await reviewer.action({
      request: requestFor({ method: "PATCH", body: { domainId: "domain-2" } } as Case),
      params: { cycleId: CYCLE, reviewerId: "cr-1" },
      context: {},
    } as any)) as Response;

    expect(res.status).toBe(403);
    expect(vi.mocked(requireCycleAccess).mock.calls.map((call) => call[3])).toEqual([DOMAIN, "domain-2"]);
    expect(rosterLib.updateReviewerDomain).not.toHaveBeenCalled();
  });

  it.each([
    ["reviewer", reviewer.action, "DELETE", { cycleId: CYCLE, reviewerId: "cr-other-cycle" }, undefined],
    ["interviewer", interviewers.action, "DELETE", { cycleId: CYCLE }, { interviewerId: "ci-other-cycle" }],
  ] as const)("returns 404 for a %s that is not on this cycle", async (_label, handler, method, params, body) => {
    vi.mocked(requireCycleAccess).mockResolvedValue(null);

    const res = (await handler({
      request: requestFor({ method, body } as Case),
      params,
      context: {},
    } as any)) as Response;

    expect(res.status).toBe(404);
    expect(writesMade()).toEqual([]);
  });
});
