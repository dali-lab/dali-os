import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/forms/lib/form-binding.server", () => ({ withFormLock: vi.fn(async (_id: string, fn: () => unknown) => fn()), claimForm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { setFormBinding } from "../feedback.server";

const m = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $transaction: ReturnType<typeof vi.fn>;
};
const args = { offeringId: "off-1", slot: "session-feedback", formId: "f1", actorId: "ins-1" };
const request = new Request("http://x");

beforeEach(() => {
  vi.resetAllMocks();
  m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(emit).mockResolvedValue(undefined);
  m.educationFormBinding.deleteMany ??= vi.fn();
  vi.mocked(claimForm).mockResolvedValue({ ok: true, movedFrom: [] });
});

describe("setFormBinding", () => {
  it("binds the form, emits offering.updated for the slot and keeps its own audit row", async () => {
    expect(await setFormBinding({ ...args, request })).toEqual({ ok: true });
    expect(m.educationFormBinding.upsert).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.offering.updated",
      entityId: "off-1",
      actor: { kind: "member", userId: "ins-1" },
      data: { fields: ["formBinding:session-feedback"] },
      request,
    });
    expect(logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "education.form-binding.set" }));
  });

  it("unbinds when no form is given and still emits", async () => {
    await setFormBinding({ ...args, formId: null });
    expect(m.educationFormBinding.deleteMany).toHaveBeenCalledWith({ where: { offeringId: "off-1", slot: "session-feedback" } });
    expect(claimForm).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("binds an unpublished form", async () => {
    expect(await setFormBinding(args)).toEqual({ ok: true });
    expect(claimForm).toHaveBeenCalledWith(
      expect.objectContaining({ formId: "f1", selfKey: "education-feedback:off-1:session-feedback", allowMove: undefined }),
    );
    expect(withFormLock).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
  });

  it("refuses unknown slots, missing forms and forms used elsewhere without emitting", async () => {
    expect(await setFormBinding({ ...args, slot: "nope" })).toMatchObject({ status: 400 });
    vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "That form no longer exists.", status: 404 });
    expect(await setFormBinding(args)).toMatchObject({ status: 404 });
    vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "Used elsewhere", status: 409, needsMove: true });
    expect(await setFormBinding(args)).toEqual({ error: "Used elsewhere", status: 409, needsMove: true });
    expect(emit).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("passes the move acknowledgement through", async () => {
    await setFormBinding({ ...args, allowMove: true });
    expect(claimForm).toHaveBeenCalledWith(expect.objectContaining({ allowMove: true }));
  });

  it("emits and audits nothing when the write throws, and uses a passed tx", async () => {
    m.educationFormBinding.upsert.mockRejectedValueOnce(new Error("db"));
    await expect(setFormBinding(args)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
    const tx = { educationFormBinding: { upsert: vi.fn() } };
    await setFormBinding(args, tx as never);
    expect(m.$transaction).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});
