import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({
  requirePartnerAccount: vi.fn(),
  requirePartnerOrgAccess: vi.fn(),
}));
vi.mock("~/partners/lib/application-form.server", () => ({ loadApplicationForm: vi.fn() }));
vi.mock("~/partners/lib/partner-survey.server", () => ({ loadSurveyForm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requirePartnerAccount, requirePartnerOrgAccess } from "~/partners/lib/partner-auth.server";
import { loadApplicationForm } from "~/partners/lib/application-form.server";
import { loadSurveyForm } from "~/partners/lib/partner-survey.server";
import { loader as applyLoader } from "~/partners/routes/partner.apply";
import { loader as surveyLoader } from "~/partners/routes/partner.survey.$projectPartnerId";

const db = prisma as unknown as Record<string, any>;

const FORM = {
  formId: "form-1",
  name: "Application",
  versionId: "ver-1",
  versionUpdatedAt: "2026-01-01T00:00:00.000Z",
  description: null,
  confirmationMessage: [{ type: "paragraph" }],
  questions: [{ key: "org", type: "text", required: true, data: { label: "Organization" } }],
  prefill: { org: "Analytical Co" },
};

beforeEach(() => {
  vi.clearAllMocks();
  const ctx = { auth: { user: { sub: "user-1" } }, contact: { id: "c1" } };
  (requirePartnerAccount as any).mockResolvedValue(ctx);
  (requirePartnerOrgAccess as any).mockResolvedValue(ctx);
  (loadApplicationForm as any).mockResolvedValue(FORM);
  (loadSurveyForm as any).mockResolvedValue(FORM);
  db.projectPartner = {
    findUnique: vi.fn().mockResolvedValue({
      id: "pp-1",
      surveySubmissionId: null,
      partnerOrgId: "org-1",
      project: { name: "Kiosk" },
    }),
  };
});

describe("partner.apply loader", () => {
  it("loads the form for the signed-in partner and passes prefill and confirmation through", async () => {
    const data = await applyLoader({ request: new Request("http://x/partner/apply"), params: {}, context: {} } as any);
    expect(loadApplicationForm).toHaveBeenCalledWith("user-1");
    expect(data.applicationForm).toMatchObject({
      name: "Application",
      prefill: { org: "Analytical Co" },
      confirmationMessage: FORM.confirmationMessage,
      versionUpdatedAt: FORM.versionUpdatedAt,
    });
  });

  it("returns no form when none is bound", async () => {
    (loadApplicationForm as any).mockResolvedValue(null);
    const data = await applyLoader({ request: new Request("http://x/partner/apply"), params: {}, context: {} } as any);
    expect(data.applicationForm).toBeNull();
  });
});

describe("partner.survey loader", () => {
  const run = () =>
    surveyLoader({
      request: new Request("http://x/partner/survey/pp-1"),
      params: { projectPartnerId: "pp-1" },
      context: {},
    } as any);

  it("loads the survey for the signed-in partner and passes prefill and confirmation through", async () => {
    const data = await run();
    expect(loadSurveyForm).toHaveBeenCalledWith("user-1");
    expect(data.surveyForm).toMatchObject({
      name: "Application",
      prefill: { org: "Analytical Co" },
      confirmationMessage: FORM.confirmationMessage,
    });
  });

  it("does not load the form once the survey was submitted", async () => {
    db.projectPartner.findUnique.mockResolvedValue({
      id: "pp-1",
      surveySubmissionId: "s1",
      partnerOrgId: "org-1",
      project: { name: "Kiosk" },
    });
    const data = await run();
    expect(data).toMatchObject({ alreadySubmitted: true, surveyForm: null });
    expect(loadSurveyForm).not.toHaveBeenCalled();
  });
});
