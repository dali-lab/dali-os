import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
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
  m.form.findUnique.mockResolvedValue({ id: "f1", published: true, publicToken: "tok" });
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
    expect(m.form.findUnique).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("refuses unknown slots, missing forms and unpublished forms without emitting", async () => {
    expect(await setFormBinding({ ...args, slot: "nope" })).toMatchObject({ status: 400 });
    m.form.findUnique.mockResolvedValue(null);
    expect(await setFormBinding(args)).toMatchObject({ status: 404 });
    m.form.findUnique.mockResolvedValue({ id: "f1", published: false, publicToken: null });
    expect(await setFormBinding(args)).toMatchObject({ status: 400 });
    expect(emit).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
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
