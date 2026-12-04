import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { patchScheduledMeeting } from "../meeting-events.server";

const update = prisma.scheduledMeeting.update as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  update.mockResolvedValue({});
});

describe("patchScheduledMeeting", () => {
  it("writes the fields and emits one fields update naming what changed", async () => {
    await patchScheduledMeeting("m1", { recordPrompt: false }, "record_prompt", "u1");
    expect(update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { recordPrompt: false } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.updated",
      entityId: "m1",
      actor: { kind: "member", userId: "u1" },
      data: { scope: "fields", field: "record_prompt" },
      request: undefined,
    });
  });

  it("uses the caller's transaction instead of opening one", async () => {
    const tx = { scheduledMeeting: { update: vi.fn().mockResolvedValue({}) } };
    await patchScheduledMeeting("m1", { rooms: { disconnect: { id: "r1" } } }, "rooms", "u1", tx as never);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.scheduledMeeting.update).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ data: { scope: "fields", field: "rooms" } }));
  });

  it("emits nothing when the write throws", async () => {
    update.mockRejectedValueOnce(new Error("db down"));
    await expect(patchScheduledMeeting("m1", { attendanceMode: "SelfCheckIn" }, "attendance_mode", "u1")).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });
});
