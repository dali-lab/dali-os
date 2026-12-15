import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/forms/lib/form-binding.server", () => ({ withFormLock: vi.fn(async (_id: string, fn: () => unknown) => fn()), claimForm: vi.fn(async () => ({ ok: true, movedFrom: [] })) }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn().mockResolvedValue([]) }));
vi.mock("~/hiring/lib/cycle-domain.server", () => ({
  addCycleDomains: vi.fn(),
  removeCycleDomains: vi.fn(),
  setCycleDomain: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/application-form.server", () => ({
  addDomainChallenge: vi.fn(),
  removeDomainChallenge: vi.fn(),
  createCycleApplicationForm: vi.fn(),
  createCycleContinuedInterestForm: vi.fn(),
}));
vi.mock("~/hiring/lib/extension-notice", () => ({ resendExtensionNotice: vi.fn() }));
vi.mock("~/hiring/lib/domain-added-notice", () => ({ sendDomainAddedNotice: vi.fn() }));
vi.mock("~/hiring/lib/domain-windows.server", () => ({ canEditDomainSetup: vi.fn(), setDomainReady: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ invalidateActiveCycles: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { updateCycle } from "~/hiring/lib/cycle-update.server";
import { addCycleDomains, removeCycleDomains, setCycleDomain } from "~/hiring/lib/cycle-domain.server";
import { createCycleApplicationForm, createCycleContinuedInterestForm } from "~/hiring/lib/application-form.server";
import { resendExtensionNotice } from "~/hiring/lib/extension-notice";
import { sendDomainAddedNotice } from "~/hiring/lib/domain-added-notice";
import { canEditDomainSetup } from "~/hiring/lib/domain-windows.server";
import { invalidateActiveCycles } from "~/hiring/lib/cycles";
import { LEAD_CYCLE_ACTIONS, type LeadCycleActionContext } from "~/hiring/lib/lead-cycle-actions.server";

const CYCLE = "cycle-1";
const ACTOR = "lead-1";
const db = prisma as unknown as Record<string, any>;

function run(intent: string, form: Record<string, string> = {}, tab?: string) {
  const formData = new FormData();
  for (const [k, v] of Object.entries({ intent, ...form })) formData.set(k, v);
  const ctx: LeadCycleActionContext = {
    request: new Request(`http://localhost/hiring/lead/cycle/${CYCLE}${tab ? `?tab=${tab}` : ""}`, { method: "POST" }),
    formData,
    intent,
    cycleId: CYCLE,
    actorId: ACTOR,
    applicants: "Students",
  };
  return LEAD_CYCLE_ACTIONS[intent](ctx) as Promise<Response>;
}

const location = (res: Response) => res.headers.get("Location");

beforeEach(() => {
  vi.clearAllMocks();
  db.applicationCycle = { update: vi.fn().mockResolvedValue({}), findUnique: vi.fn() };
  db.applicationCycleStatusUpdate = { findFirst: vi.fn().mockResolvedValue({ newStatus: "Draft" }) };
  db.applicationReview = { count: vi.fn().mockResolvedValue(0) };
  db.domainApplicationCycle = {
    findUnique: vi.fn(),
    create: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
  };
});

describe("LEAD_CYCLE_ACTIONS", () => {
  it("has a handler for every intent the page posts, and nothing inherited", () => {
    expect(Object.keys(LEAD_CYCLE_ACTIONS)).toHaveLength(27);
    expect(Object.hasOwn(LEAD_CYCLE_ACTIONS, "constructor")).toBe(false);
  });

  describe("redirects", () => {
    it("keeps the active tab on the way back", async () => {
      db.applicationCycle.update.mockResolvedValue({});
      const res = await run("set-anonymize-review", { anonymizeReview: "on" }, "review");
      expect(location(res)).toBe(`/hiring/lead/cycle/${CYCLE}?tab=review`);
    });
  });

  describe("resend-extension-notice", () => {
    const outcome = (r: object) => vi.mocked(resendExtensionNotice).mockResolvedValue({ attempted: 0, succeeded: 0, failed: 0, alreadySent: 0, ...r } as any);
    it.each([
      [{ outcome: "no_extension" }, "extension-notice-no-extension"],
      [{ outcome: "preflight_skipped" }, "extension-notice-not-configured"],
      [{ outcome: "sent", attempted: 0 }, "extension-notice-noop"],
      [{ outcome: "sent", attempted: 2, alreadySent: 2 }, "extension-notice-all-sent"],
      [{ outcome: "sent", attempted: 3, succeeded: 2, failed: 1 }, "extension-notice-partial"],
      [{ outcome: "sent", attempted: 2, succeeded: 2 }, "extension-notice-sent"],
    ])("maps %o to %s", async (result, notice) => {
      outcome(result);
      const res = await run("resend-extension-notice");
      expect(new URL(location(res)!, "http://x").searchParams.get("notice")).toBe(notice);
      expect(resendExtensionNotice).toHaveBeenCalledWith(CYCLE);
    });
    it("reports the counts", async () => {
      outcome({ outcome: "sent", attempted: 3, succeeded: 2, failed: 1, alreadySent: 0 });
      const sp = new URL(location(await run("resend-extension-notice"))!, "http://x").searchParams;
      expect([sp.get("sent"), sp.get("failed"), sp.get("skipped")]).toEqual(["2", "1", "0"]);
    });
  });

  describe("set-general-rubric", () => {
    it("writes the picked version", async () => {
      await run("set-general-rubric", { rubricVersionId: "rv1" });
      expect(updateCycle).toHaveBeenCalledWith({ cycleId: CYCLE, data: { generalRubricVersionId: "rv1" }, actorId: ACTOR, request: expect.any(Request) });
    });
    it("clears it when posted empty", async () => {
      await run("set-general-rubric", { rubricVersionId: "" });
      expect(updateCycle).toHaveBeenCalledWith({ cycleId: CYCLE, data: { generalRubricVersionId: null }, actorId: ACTOR, request: expect.any(Request) });
    });
    it("writes nothing once reviews exist", async () => {
      db.applicationReview.count.mockResolvedValue(2);
      await run("set-general-rubric", { rubricVersionId: "rv1" });
      expect(updateCycle).not.toHaveBeenCalled();
    });
  });

  describe("set-anonymize-review", () => {
    it("turns blind review on for 'on' and off when the field is absent", async () => {
      await run("set-anonymize-review", { anonymizeReview: "on" });
      expect(updateCycle).toHaveBeenLastCalledWith({ cycleId: CYCLE, data: { anonymizeReview: true }, actorId: ACTOR, request: expect.any(Request) });
      await run("set-anonymize-review");
      expect(updateCycle).toHaveBeenLastCalledWith({ cycleId: CYCLE, data: { anonymizeReview: false }, actorId: ACTOR, request: expect.any(Request) });
    });
  });

  describe("application forms", () => {
    it("create-application-form binds a new form for the actor", async () => {
      await run("create-application-form");
      expect(createCycleApplicationForm).toHaveBeenCalledWith(CYCLE, ACTOR, expect.any(Request));
    });
    it("set-application-form stores the picked form or null", async () => {
      await run("set-application-form", { formId: "f1" });
      expect(updateCycle).toHaveBeenLastCalledWith({ cycleId: CYCLE, data: { applicationFormId: "f1" }, actorId: ACTOR, request: expect.any(Request) });
      await run("set-application-form", { formId: "" });
      expect(updateCycle).toHaveBeenLastCalledWith({ cycleId: CYCLE, data: { applicationFormId: null }, actorId: ACTOR, request: expect.any(Request) });
    });
    it("set-application-form refuses a change once the cycle has left Draft", async () => {
      db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
      vi.mocked(updateCycle).mockClear();
      const res = await run("set-application-form", { formId: "f1" });
      expect(res.status).toBe(409);
      expect(updateCycle).not.toHaveBeenCalled();
      const cleared = await run("set-application-form", { formId: "" });
      expect(cleared.status).toBe(409);
    });
    it("set-application-form refuses a trashed form and a form used elsewhere", async () => {
      vi.mocked(updateCycle).mockClear();
      vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "That form no longer exists.", status: 404 });
      expect((await run("set-application-form", { formId: "gone" })).status).toBe(404);
      vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "Used elsewhere", status: 409, needsMove: true });
      const res = await run("set-application-form", { formId: "f1" });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "Used elsewhere", needsMove: true });
      expect(updateCycle).not.toHaveBeenCalled();
    });
    it("set-application-form passes the move acknowledgement", async () => {
      await run("set-application-form", { formId: "f1", allowMove: "1" });
      expect(claimForm).toHaveBeenLastCalledWith(
        expect.objectContaining({ formId: "f1", selfKey: `hiring-application:${CYCLE}`, allowMove: true }),
      );
      expect(withFormLock).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
    });
    it("create-continued-interest-form binds a new form for the actor", async () => {
      await run("create-continued-interest-form");
      expect(createCycleContinuedInterestForm).toHaveBeenCalledWith(CYCLE, ACTOR, expect.any(Request));
    });
    it("set-continued-interest-form stores the picked form or null", async () => {
      await run("set-continued-interest-form", { formId: "f2" });
      expect(updateCycle).toHaveBeenLastCalledWith({ cycleId: CYCLE, data: { continuedInterestFormId: "f2" }, actorId: ACTOR, request: expect.any(Request) });
      await run("set-continued-interest-form", { formId: "" });
      expect(updateCycle).toHaveBeenLastCalledWith({ cycleId: CYCLE, data: { continuedInterestFormId: null }, actorId: ACTOR, request: expect.any(Request) });
    });
  });

  describe("add-domain / remove-domain", () => {
    it("adds a domain while the cycle is Draft or Open", async () => {
      for (const s of ["Draft", "Open"]) {
        db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: s });
        await run("add-domain", { domainId: "d1" });
      }
      expect(addCycleDomains).toHaveBeenCalledTimes(2);
      expect(addCycleDomains).toHaveBeenCalledWith({ cycleId: CYCLE, domainIds: ["d1"], actorId: ACTOR, request: expect.any(Request) });
    });
    it("returns 409 and writes nothing when adding after review started", async () => {
      db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "UnderReview" });
      const res = await run("add-domain", { domainId: "d1" });
      expect(res.status).toBe(409);
      expect(addCycleDomains).not.toHaveBeenCalled();
    });
    it("removes a domain only when its setup is still editable", async () => {
      vi.mocked(canEditDomainSetup).mockResolvedValue(true);
      await run("remove-domain", { domainId: "d1" });
      expect(removeCycleDomains).toHaveBeenCalledWith({
        cycleId: CYCLE,
        where: { domainId: "d1" },
        actorId: ACTOR,
        request: expect.any(Request),
      });
      vi.mocked(canEditDomainSetup).mockResolvedValue(false);
      const res = await run("remove-domain", { domainId: "d2" });
      expect(res.status).toBe(409);
      expect(removeCycleDomains).toHaveBeenCalledTimes(1);
    });
  });

  describe("set-domain-close-date", () => {
    it("requires a domain", async () => {
      expect((await run("set-domain-close-date", {})).status).toBe(400);
    });
    it("returns 409 once the cycle is past Open", async () => {
      db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "UnderReview" });
      expect((await run("set-domain-close-date", { domainId: "d1", closeDate: "2099-01-01" })).status).toBe(409);
      expect(setCycleDomain).not.toHaveBeenCalled();
    });
    it("rejects a date that has passed", async () => {
      const res = await run("set-domain-close-date", { domainId: "d1", closeDate: "2001-01-01" });
      expect(res.status).toBe(400);
      expect(setCycleDomain).not.toHaveBeenCalled();
    });
    it("returns 409 when the domain isn't in the cycle", async () => {
      db.domainApplicationCycle.findUnique.mockResolvedValue(null);
      expect((await run("set-domain-close-date", { domainId: "d1", closeDate: "2099-01-01" })).status).toBe(409);
      expect(setCycleDomain).not.toHaveBeenCalled();
    });
    it("stores a future date and clears the active-cycle cache", async () => {
      db.domainApplicationCycle.findUnique.mockResolvedValue({ domainId: "d1" });
      const res = await run("set-domain-close-date", { domainId: "d1", closeDate: "2099-01-01" });
      expect(res).toEqual({ ok: true });
      expect(setCycleDomain).toHaveBeenCalledWith({
        cycleId: CYCLE,
        domainId: "d1",
        data: { closeDate: expect.any(Date) },
        actorId: ACTOR,
        request: expect.any(Request),
      });
      expect(invalidateActiveCycles).toHaveBeenCalled();
    });
    it("clears the date when posted empty", async () => {
      db.domainApplicationCycle.findUnique.mockResolvedValue({ domainId: "d1" });
      await run("set-domain-close-date", { domainId: "d1", closeDate: "" });
      expect(vi.mocked(setCycleDomain).mock.calls[0]![0].data).toEqual({ closeDate: null });
    });
  });

  describe("notify-domain-added", () => {
    const sent = (r: object) => vi.mocked(sendDomainAddedNotice).mockResolvedValue({ sent: 0, alreadySent: 0, skipped: 0, ...r } as any);
    const ready = () => {
      db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
      db.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
    };
    it("does nothing without confirm=true", async () => {
      await run("notify-domain-added", { domainId: "d1" });
      expect(sendDomainAddedNotice).not.toHaveBeenCalled();
    });
    it("returns 409 when the cycle is not Open", async () => {
      db.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
      const res = await run("notify-domain-added", { domainId: "d1", confirm: "true" });
      expect(res.status).toBe(409);
      expect(sendDomainAddedNotice).not.toHaveBeenCalled();
    });
    it("returns 409 when the domain is not ready", async () => {
      db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
      db.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: false });
      expect((await run("notify-domain-added", { domainId: "d1", confirm: "true" })).status).toBe(409);
    });
    it.each([
      [{}, "domain-added-notice-noop"],
      [{ alreadySent: 2 }, "domain-added-notice-all-sent"],
      [{ skipped: 2 }, "domain-added-notice-not-configured"],
      [{ sent: 1, skipped: 1 }, "domain-added-notice-partial"],
      [{ sent: 2 }, "domain-added-notice-sent"],
    ])("maps %o to %s", async (result, notice) => {
      ready();
      sent(result);
      const res = await run("notify-domain-added", { domainId: "d1", confirm: "true" });
      expect(new URL(location(res)!, "http://x").searchParams.get("notice")).toBe(notice);
      expect(sendDomainAddedNotice).toHaveBeenCalledWith(CYCLE, "d1", ACTOR);
    });
  });
});
