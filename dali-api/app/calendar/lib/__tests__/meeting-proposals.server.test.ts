import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { acceptTimeProposal, createTimeProposal, declineTimeProposal } from "../meeting-proposals.server";

const proposals = prisma.meetingTimeProposal as unknown as Record<string, ReturnType<typeof vi.fn>>;
const start = new Date("2026-11-12T18:30:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  proposals.create = vi.fn().mockResolvedValue({ id: "p1" });
  proposals.update = vi.fn().mockResolvedValue({});
  proposals.updateMany = vi.fn().mockResolvedValue({ count: 2 });
});

describe("time proposals", () => {
  it("emits proposed with the meeting and time, as the proposer", async () => {
    await createTimeProposal({ meetingId: "m1", proposedByUserId: "u2", proposedStart: start });
    expect(proposals.create).toHaveBeenCalledWith({
      data: { scheduledMeetingId: "m1", proposedByUserId: "u2", proposedStart: start, status: "Pending" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.time_proposed",
      entityId: "p1",
      actor: { kind: "member", userId: "u2" },
      data: { meetingId: "m1", proposedStart: start.toISOString() },
    });
  });

  it("emits nothing when the insert throws", async () => {
    proposals.create.mockRejectedValue(new Error("down"));
    await expect(createTimeProposal({ meetingId: "m1", proposedByUserId: "u2", proposedStart: start })).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits a decline", async () => {
    await declineTimeProposal("p1", "m1", "org");
    expect(proposals.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { status: "Declined" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.time_proposal_resolved",
      entityId: "p1",
      actor: { kind: "member", userId: "org" },
      data: { meetingId: "m1", resolution: "Declined", declinedOthers: 0 },
    });
  });

  it("emits an accept with how many other pending proposals it declined", async () => {
    await acceptTimeProposal("p1", "m1", "org");
    expect(proposals.updateMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", status: "Pending", id: { not: "p1" } },
      data: { status: "Declined" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({ data: { meetingId: "m1", resolution: "Accepted", declinedOthers: 2 } }));
  });

  it("emits nothing when the accept throws", async () => {
    proposals.updateMany.mockRejectedValue(new Error("down"));
    await expect(acceptTimeProposal("p1", "m1", "org")).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });
});
