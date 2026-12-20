import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycle-access.server", () => ({ requireCycleAccess: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", () => ({ requireApiSignedOrForbidden: vi.fn() }));
vi.mock("~/hiring/lib/feedback-requests.server", () => ({
  requestFeedback: vi.fn(),
  listFeedbackRequests: vi.fn(),
  findFeedbackRequestScope: vi.fn(),
  markFeedbackAnswered: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import {
  findFeedbackRequestScope,
  listFeedbackRequests,
  markFeedbackAnswered,
  requestFeedback,
} from "~/hiring/lib/feedback-requests.server";
import { action as requestAction } from "~/hiring/routes/api.domain-applications.$id.feedback-request";
import { loader as listLoader } from "~/hiring/routes/api.cycles.$cycleId.feedback-requests";
import { action as answerAction } from "~/hiring/routes/api.feedback-requests.$id.answer";

const forbidden = () => Response.json({ error: "Forbidden" }, { status: 403 });
const post = (url = "http://localhost/x") => new Request(url, { method: "POST" });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
  vi.mocked(requireCycleAccess).mockResolvedValue(null);
  vi.mocked(requireApiSignedOrForbidden).mockResolvedValue(null);
});

describe("POST /api/hiring/domain-applications/:id/feedback-request", () => {
  it("requests feedback as the signed-in applicant", async () => {
    vi.mocked(requestFeedback).mockResolvedValue({ ok: true, requestedAt: "2026-12-10T15:00:00.000Z" });
    const res = (await requestAction({ request: post(), params: { id: "da1" } } as any)) as Response;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ requestedAt: "2026-12-10T15:00:00.000Z" });
    expect(requestFeedback).toHaveBeenCalledWith("u1", "da1");
  });

  it("passes refusals through with their status", async () => {
    vi.mocked(requestFeedback).mockResolvedValue({ ok: false, status: 409, error: "nope" });
    const res = (await requestAction({ request: post(), params: { id: "da1" } } as any)) as Response;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "nope" });
  });

  it("rejects signed-out callers", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as any);
    const res = (await requestAction({ request: post(), params: { id: "da1" } } as any)) as Response;
    expect(res.status).toBe(401);
    expect(requestFeedback).not.toHaveBeenCalled();
  });
});

describe("GET /api/hiring/cycles/:cycleId/feedback-requests", () => {
  const get = (q = "") =>
    listLoader({ request: new Request(`http://localhost/x${q}`), params: { cycleId: "c1" } } as any) as Promise<Response>;

  it("checks domain lead access for the requested domain and lists only it", async () => {
    vi.mocked(listFeedbackRequests).mockResolvedValue([]);
    const res = await get("?domainId=dev");
    expect(res.status).toBe(200);
    expect(requireCycleAccess).toHaveBeenCalledWith(expect.any(Request), "u1", "c1", "dev");
    expect(listFeedbackRequests).toHaveBeenCalledWith("c1", "dev");
  });

  it("needs cycle lead access without a domain", async () => {
    vi.mocked(requireCycleAccess).mockResolvedValue(forbidden());
    const res = await get();
    expect(res.status).toBe(403);
    expect(requireCycleAccess).toHaveBeenCalledWith(expect.any(Request), "u1", "c1", null);
    expect(listFeedbackRequests).not.toHaveBeenCalled();
  });

  it("is blocked until the confidentiality agreement is signed", async () => {
    vi.mocked(requireApiSignedOrForbidden).mockResolvedValue(forbidden());
    const res = await get("?domainId=dev");
    expect(res.status).toBe(403);
    expect(listFeedbackRequests).not.toHaveBeenCalled();
  });
});

describe("POST /api/hiring/feedback-requests/:id/answer", () => {
  const answer = () => answerAction({ request: post(), params: { id: "fr1" } } as any) as Promise<Response>;

  it("404s an unknown request", async () => {
    vi.mocked(findFeedbackRequestScope).mockResolvedValue(null);
    expect((await answer()).status).toBe(404);
  });

  it("refuses anyone without lead access to the request's role", async () => {
    vi.mocked(findFeedbackRequestScope).mockResolvedValue({ answeredAt: null, cycleId: "c1", domainId: "dev" });
    vi.mocked(requireCycleAccess).mockResolvedValue(forbidden());
    const res = await answer();
    expect(res.status).toBe(403);
    expect(requireCycleAccess).toHaveBeenCalledWith(expect.any(Request), "u1", "c1", "dev");
    expect(markFeedbackAnswered).not.toHaveBeenCalled();
  });

  it("does not overwrite an earlier answer", async () => {
    vi.mocked(findFeedbackRequestScope).mockResolvedValue({ answeredAt: new Date(), cycleId: "c1", domainId: "dev" });
    expect((await answer()).status).toBe(409);
    expect(markFeedbackAnswered).not.toHaveBeenCalled();
  });

  it("marks it answered by the lead", async () => {
    vi.mocked(findFeedbackRequestScope).mockResolvedValue({ answeredAt: null, cycleId: "c1", domainId: "dev" });
    vi.mocked(markFeedbackAnswered).mockResolvedValue({
      answeredAt: new Date("2026-12-12T15:00:00Z"),
      answeredBy: { firstName: "Grace", lastName: "Hopper" },
    } as any);
    const res = await answer();
    expect(res.status).toBe(200);
    expect(markFeedbackAnswered).toHaveBeenCalledWith("fr1", "u1");
    expect(await res.json()).toEqual({ answeredAt: "2026-12-12T15:00:00.000Z", answeredByName: "Grace Hopper" });
  });
});
