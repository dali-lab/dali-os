import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { createFormSubmission } from "~/forms/lib/form-submission.server";

const db = prisma as unknown as {
  formSubmission: { create: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};
const base = { formId: "f1", formVersionId: "v1", answers: { q: "a" } };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.formSubmission.create.mockResolvedValue({ id: "s1" });
});

describe("createFormSubmission", () => {
  it("attributes a member's own response to the member and keeps answers out of the event", async () => {
    expect(await createFormSubmission(undefined, { data: { ...base, userId: "u1" } })).toEqual({ id: "s1" });
    expect(db.formSubmission.create).toHaveBeenCalledWith({ data: { ...base, userId: "u1" }, select: { id: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "form.response_submitted",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { submissionId: "s1", submitterId: "u1", enteredById: null },
      request: undefined,
    });
  });

  it("attributes a staff-entered response to the person who entered it", async () => {
    await createFormSubmission(undefined, { data: { ...base, userId: "u1", enteredById: "staff" } });
    expect(emit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        actor: { kind: "member", userId: "staff" },
        data: { submissionId: "s1", submitterId: "u1", enteredById: "staff" },
      }),
    );
  });

  it("emits an anonymous response as the system with no submitter", async () => {
    await createFormSubmission(undefined, { data: { ...base, userId: null } });
    expect(emit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ actor: { kind: "system" }, data: { submissionId: "s1", submitterId: null, enteredById: null } }),
    );
  });

  it("uses the caller's transaction and emits nothing when the create throws", async () => {
    const tx = { formSubmission: { create: vi.fn().mockRejectedValue(new Error("boom")) } };
    await expect(createFormSubmission(tx as never, { data: { ...base, userId: "u1" } })).rejects.toThrow("boom");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
