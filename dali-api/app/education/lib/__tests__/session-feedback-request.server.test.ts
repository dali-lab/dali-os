import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/outbound.server", () => ({ enqueueOutbound: vi.fn(), drainNow: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { requestSessionFeedback } from "../feedback.server";

const m = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const args = { offeringId: "o1", sessionId: "s1", presentUserIds: ["u1", "u2"] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.educationFormBinding.findUnique.mockResolvedValue({ form: { id: "f1", name: "Feedback", published: true, publicToken: "tok" } });
  m.educationOffering.findUnique.mockResolvedValue({ title: "Design 101" });
  m.educationSession.findUnique.mockResolvedValue({ sequence: 3, feedbackRequestedAt: null });
  m.user.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
  m.notification.findFirst.mockResolvedValue(null);
  m.formSubmission.findFirst.mockResolvedValue(null);
  vi.mocked(notify).mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
});

describe("requestSessionFeedback", () => {
  it("asks everyone and stamps the session", async () => {
    const out = await requestSessionFeedback(args);
    expect(out).toEqual({ status: "done", asked: 2, skipped: 0, failures: [] });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(m.educationSession.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { feedbackRequestedAt: expect.any(Date) } });
  });

  it("reports no-form and does not stamp when no published form is bound", async () => {
    m.educationFormBinding.findUnique.mockResolvedValue(null);
    expect(await requestSessionFeedback(args)).toEqual({ status: "no-form" });
    expect(notify).not.toHaveBeenCalled();
    expect(m.educationSession.update).not.toHaveBeenCalled();
  });

  it("counts people already asked as skipped", async () => {
    m.notification.findFirst.mockResolvedValueOnce({ id: "n1" }).mockResolvedValue(null);
    const out = await requestSessionFeedback(args);
    expect(out).toMatchObject({ asked: 1, skipped: 1 });
    expect(m.educationSession.update).toHaveBeenCalled();
  });

  it("returns failures and leaves the session unstamped when a send fails", async () => {
    const boom = new Error("boom");
    vi.mocked(notify).mockRejectedValueOnce(boom).mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
    const out = await requestSessionFeedback(args);
    expect(out).toEqual({ status: "done", asked: 1, skipped: 0, failures: [{ userId: "u1", error: boom }] });
    expect(m.educationSession.update).not.toHaveBeenCalled();
  });

  it("leaves the session unstamped when every send fails", async () => {
    vi.mocked(notify).mockRejectedValue(new Error("down"));
    const out = await requestSessionFeedback(args);
    expect(out).toMatchObject({ asked: 0, failures: [{ userId: "u1" }, { userId: "u2" }] });
    expect(m.educationSession.update).not.toHaveBeenCalled();
  });

  it("does not restamp a session that was already stamped", async () => {
    m.educationSession.findUnique.mockResolvedValue({ sequence: 3, feedbackRequestedAt: new Date() });
    await requestSessionFeedback(args);
    expect(m.educationSession.update).not.toHaveBeenCalled();
  });

  it("reports missing when the session or offering is gone", async () => {
    m.educationSession.findUnique.mockResolvedValue(null);
    expect(await requestSessionFeedback(args)).toEqual({ status: "missing" });
  });
});
