import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/partners/lib/application-form.server", () => ({
  setApplicationFormBinding: vi.fn(),
  clearApplicationFormBinding: vi.fn(),
  getApplicationFormBinding: vi.fn(),
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), getCoreAccessTermIds: vi.fn() }));
vi.mock("~/partners/lib/partner-survey.server", () => ({
  setSurveyFormBinding: vi.fn(),
  clearSurveyFormBinding: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { setApplicationFormBinding, clearApplicationFormBinding } from "~/partners/lib/application-form.server";
import { setSurveyFormBinding, clearSurveyFormBinding } from "~/partners/lib/partner-survey.server";
import { action } from "~/partners/routes/core.partners.settings";

const db = prisma as unknown as Record<string, any>;

function callAction(fields: Record<string, string | string[]>) {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) v.forEach((x) => form.append(k, x));
    else form.append(k, v);
  }
  const request = new Request("http://localhost/core/partners/settings", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  return action({ request, params: {}, context: {} } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: "core-1", type: "member" },
  } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  db.partnerCrmSettings.upsert.mockResolvedValue({});
});

describe("partner CRM settings action", () => {
  it("rejects non-Core callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = await callAction({ intent: "settings-save", staleDays: "7" });
    expect(res).toMatchObject({ error: expect.stringContaining("permission") });
    expect(db.partnerCrmSettings.upsert).not.toHaveBeenCalled();
  });

  it("saves the interview panel and stale threshold", async () => {
    const res = await callAction({
      intent: "settings-save",
      interviewPanelUserIds: ["u1", "u2"],
      staleDays: "21",
    });
    expect(res).toEqual({ ok: true });
    expect(db.partnerCrmSettings.upsert).toHaveBeenCalledWith({
      where: { id: "default" },
      create: { id: "default", interviewPanelUserIds: ["u1", "u2"], staleDays: 21 },
      update: { interviewPanelUserIds: ["u1", "u2"], staleDays: 21 },
    });
  });

  it("falls back to the default stale threshold for a non-positive value", async () => {
    await callAction({ intent: "settings-save", staleDays: "0" });
    expect(db.partnerCrmSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ staleDays: 14 }) }),
    );
  });

  it("an empty interview panel means everyone", async () => {
    await callAction({ intent: "settings-save", staleDays: "14" });
    expect(db.partnerCrmSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ interviewPanelUserIds: [] }) }),
    );
  });

  it("rejects an unknown intent", async () => {
    const res = await callAction({ intent: "explode" });
    expect(res).toMatchObject({ error: "Unknown action." });
  });

  it("binds the survey form", async () => {
    vi.mocked(setSurveyFormBinding).mockResolvedValue({ ok: true });
    const res = await callAction({ intent: "bind-survey-form", formId: "form-1" });
    expect(setSurveyFormBinding).toHaveBeenCalledWith("form-1", "core-1", { allowMove: false });
    expect(res).toEqual({ ok: true });
  });

  it("requires a formId to bind the survey form", async () => {
    const res = await callAction({ intent: "bind-survey-form", formId: "" });
    expect(res).toMatchObject({ error: expect.stringContaining("Choose a form") });
    expect(setSurveyFormBinding).not.toHaveBeenCalled();
  });

  it("surfaces an error from setSurveyFormBinding", async () => {
    vi.mocked(setSurveyFormBinding).mockResolvedValue({ ok: false, error: "gone" });
    const res = await callAction({ intent: "bind-survey-form", formId: "form-1" });
    expect(res).toEqual({ error: "gone", needsMove: false });
  });

  it("clears the survey form binding", async () => {
    const res = await callAction({ intent: "clear-survey-form" });
    expect(clearSurveyFormBinding).toHaveBeenCalled();
    expect(res).toEqual({ ok: true });
  });
});

describe("partner CRM settings audit trail", () => {
  const logged = () => vi.mocked(logAuditEvent).mock.calls.map(([e]) => [e.action, e.userId, e.targetId, e.metadata]);

  it("logs a settings save with the threshold and panel before and after", async () => {
    db.partnerCrmSettings.findUnique.mockResolvedValue({ interviewPanelUserIds: ["u1"], staleDays: 14 });

    await callAction({ intent: "settings-save", interviewPanelUserIds: ["u1", "u2"], staleDays: "21" });

    expect(logged()).toEqual([
      [
        "partner.settings.save",
        "core-1",
        "default",
        {
          staleDays: { before: 14, after: 21 },
          interviewPanelUserIds: { before: ["u1"], after: ["u1", "u2"] },
        },
      ],
    ]);
  });

  it("logs binding and clearing the application and survey forms", async () => {
    vi.mocked(setApplicationFormBinding).mockResolvedValue({ ok: true } as never);
    vi.mocked(setSurveyFormBinding).mockResolvedValue({ ok: true });

    await callAction({ intent: "bind-form", formId: "form-a" });
    await callAction({ intent: "clear-form" });
    await callAction({ intent: "bind-survey-form", formId: "form-s" });
    await callAction({ intent: "clear-survey-form" });

    expect(logged()).toEqual([
      ["partner.form-binding.set", "core-1", "form-a", { slot: "application", formId: "form-a" }],
      ["partner.form-binding.clear", "core-1", "application", { slot: "application", formId: null }],
      ["partner.form-binding.set", "core-1", "form-s", { slot: "survey", formId: "form-s" }],
      ["partner.form-binding.clear", "core-1", "survey", { slot: "survey", formId: null }],
    ]);
    expect(clearApplicationFormBinding).toHaveBeenCalled();
  });

  it("logs nothing when a binding is refused, missing a form, or the caller is not Core", async () => {
    vi.mocked(setApplicationFormBinding).mockResolvedValue({ ok: false, error: "gone" } as never);
    await callAction({ intent: "bind-form", formId: "form-a" });
    await callAction({ intent: "bind-survey-form", formId: "" });
    vi.mocked(isCore).mockResolvedValue(false);
    await callAction({ intent: "clear-survey-form" });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});
