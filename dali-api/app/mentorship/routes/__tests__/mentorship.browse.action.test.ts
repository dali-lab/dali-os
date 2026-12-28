import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), currentTerm: vi.fn(), getUserRoles: vi.fn(async () => ({ isCore: true })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("../../lib/term-forms.server", () => ({ loadTermForms: vi.fn(), setTermForm: vi.fn() }));
vi.mock("../../lib/form-assignments.server", () => ({
  assignFormToTerm: vi.fn(),
  loadFormAssignments: vi.fn(),
  countTermPairs: vi.fn(),
}));
vi.mock("~/projects/lib/form-slots", () => ({ listSelectableForms: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { setTermForm } from "../../lib/term-forms.server";
import { assignFormToTerm } from "../../lib/form-assignments.server";
import { action } from "../mentorship.browse";

function post(fields: Record<string, string>) {
  return action({
    request: new Request("http://localhost/mentorship/browse", {
      method: "POST",
      body: new URLSearchParams(fields),
    }),
  } as any);
}

const LINK = { intent: "link-form", termId: "term1", domainId: "dev", role: "mentee", formId: "f1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core1" } } as any);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
});

describe("mentorship browse action", () => {
  it("links a form for Core", async () => {
    vi.mocked(setTermForm).mockResolvedValue({ ok: true });
    expect(await post(LINK)).toEqual({ ok: true });
    expect(setTermForm).toHaveBeenCalledWith("term1", "dev", "mentee", "f1", expect.any(String), expect.any(Request), undefined, { allowMove: false });
  });

  it("answers a form used elsewhere with a 409, and moves it when acknowledged", async () => {
    vi.mocked(setTermForm).mockResolvedValueOnce({ ok: false, error: "Used elsewhere", needsMove: true });
    const res = (await post(LINK)) as Response;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Used elsewhere", needsMove: true });
    vi.mocked(setTermForm).mockResolvedValueOnce({ ok: true });
    await post({ ...LINK, allowMove: "1" });
    expect(setTermForm).toHaveBeenLastCalledWith("term1", "dev", "mentee", "f1", expect.any(String), expect.any(Request), undefined, { allowMove: true });
  });

  it("unlinks when the form is cleared", async () => {
    vi.mocked(setTermForm).mockResolvedValue({ ok: true });
    await post({ ...LINK, formId: "" });
    expect(setTermForm).toHaveBeenCalledWith("term1", "dev", "mentee", null, expect.any(String), expect.any(Request), undefined, { allowMove: false });
  });

  it("refuses anyone who isn't Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = (await post(LINK)) as Response;
    expect(res.status).toBe(403);
    expect(setTermForm).not.toHaveBeenCalled();
  });

  it.each([
    { ...LINK, role: "lead" },
    { ...LINK, termId: "" },
    { ...LINK, domainId: "" },
    { ...LINK, intent: "other" },
  ])("rejects a malformed request (%o)", async (fields) => {
    const res = (await post(fields)) as Response;
    expect(res.status).toBe(400);
    expect(setTermForm).not.toHaveBeenCalled();
  });

  describe("assign-form", () => {
    const ASSIGN = { intent: "assign-form", termId: "term1", formId: "f1", week: "3" };

    it("assigns the form for Core and returns the confirmation details", async () => {
      vi.mocked(assignFormToTerm).mockResolvedValue({ ok: true, formName: "Midterm", week: 3, recipients: 12 });
      expect(await post(ASSIGN)).toEqual({ ok: true, formName: "Midterm", week: 3, recipients: 12 });
      expect(assignFormToTerm).toHaveBeenCalledWith({ termId: "term1", formId: "f1", week: 3, userId: "core1" });
    });

    it("refuses anyone who isn't Core", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      const res = (await post(ASSIGN)) as Response;
      expect(res.status).toBe(403);
      expect(assignFormToTerm).not.toHaveBeenCalled();
    });

    it("answers 404 and assigns nothing while the flag is off", async () => {
      vi.mocked(isFeatureEnabled).mockResolvedValue(false);
      const res = (await post(ASSIGN)) as Response;
      expect(res.status).toBe(404);
      expect(isFeatureEnabled).toHaveBeenCalledWith("mentorship-assign-form", "core1", { isCore: true }, expect.any(Request));
      expect(assignFormToTerm).not.toHaveBeenCalled();
    });

    it("passes a duplicate refusal back with its status", async () => {
      vi.mocked(assignFormToTerm).mockResolvedValue({ ok: false, error: "Already assigned.", status: 409 });
      const res = (await post(ASSIGN)) as Response;
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ ok: false, error: "Already assigned." });
    });
  });
});
