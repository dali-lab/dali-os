import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../partner-activity.server", () => ({ logPartnerActivity: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { logPartnerActivity } from "../partner-activity.server";
import { recordSurveyResponse } from "../partner-survey-response.server";

const db = prisma as any;
const request = new Request("http://x");
const args = {
  link: { id: "pp1", partnerOrgId: "o1", projectName: "Alpha" },
  survey: { formId: "f1", versionId: "v1" },
  answers: { q: "a" },
  userId: "u1",
  contactId: "c1",
  request,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.formSubmission = { create: vi.fn().mockResolvedValue({ id: "s1" }) };
  db.projectPartner = { update: vi.fn() };
});

describe("recordSurveyResponse", () => {
  it("stores the submission, marks the link, logs the timeline row and emits as the partner", async () => {
    expect(await recordSurveyResponse(args)).toEqual({ id: "s1" });
    expect(db.formSubmission.create).toHaveBeenCalledWith({
      data: { formId: "f1", formVersionId: "v1", userId: "u1", answers: { q: "a" } },
      select: { id: true },
    });
    expect(db.projectPartner.update).toHaveBeenCalledWith({ where: { id: "pp1" }, data: { surveySubmissionId: "s1" } });
    expect(logPartnerActivity).toHaveBeenCalledWith(db, expect.objectContaining({ type: "SurveyReceived", orgId: "o1", contactId: "c1" }));
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(db, {
      type: "form.response_submitted",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { submissionId: "s1", submitterId: "u1", enteredById: null },
      request,
    });
    expect(emit).toHaveBeenCalledWith(db, {
      type: "partner.survey.responded",
      entityId: "pp1",
      actor: { kind: "member", userId: "u1" },
      data: { partnerOrgId: "o1" },
      request,
    });
  });

  it("emits nothing when a write throws", async () => {
    db.projectPartner.update.mockRejectedValue(new Error("boom"));
    await expect(recordSurveyResponse(args)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalledWith(db, expect.objectContaining({ type: "partner.survey.responded" }));
  });
});
