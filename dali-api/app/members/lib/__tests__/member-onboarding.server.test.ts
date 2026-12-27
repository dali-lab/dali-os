import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { markMemberOnboarded, setFigmaInvited } from "../member-onboarding.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.dALIMember.updateMany.mockResolvedValue({ count: 1 });
  db.user.update.mockResolvedValue({});
});

describe("markMemberOnboarded", () => {
  it("stamps the first completion and emits member.onboarded for the member", async () => {
    const at = new Date("2026-10-01");
    await markMemberOnboarded("u1", at);
    expect(db.dALIMember.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", onboardedAt: null }, data: { onboardedAt: at } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.onboarded",
      entityId: "u1",
      actor: { kind: "member", userId: "u1" },
      data: {},
    });
  });

  it("emits nothing for a member who already finished onboarding", async () => {
    db.dALIMember.updateMany.mockResolvedValue({ count: 0 });
    await markMemberOnboarded("u1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { dALIMember: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) } };
    await markMemberOnboarded("u1", new Date(), tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("setFigmaInvited", () => {
  const request = new Request("http://x");

  it("stamps the invite and emits member.figma_invite.set attributed to the actor", async () => {
    await setFigmaInvited({ userId: "u1", invited: true, actorId: "core", request });
    expect(db.user.update.mock.calls[0][0]).toMatchObject({ where: { id: "u1" } });
    expect(db.user.update.mock.calls[0][0].data.figmaInvitedAt).toBeInstanceOf(Date);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.figma_invite.set",
      entityId: "u1",
      actor: { kind: "member", userId: "core" },
      data: { invited: true },
      request,
    });
  });

  it("clears the invite", async () => {
    await setFigmaInvited({ userId: "u1", invited: false, actorId: "core" });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { figmaInvitedAt: null } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { invited: false } });
  });

  it("emits nothing when the write throws", async () => {
    db.user.update.mockRejectedValue(new Error("boom"));
    await expect(setFigmaInvited({ userId: "u1", invited: true, actorId: "core" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
