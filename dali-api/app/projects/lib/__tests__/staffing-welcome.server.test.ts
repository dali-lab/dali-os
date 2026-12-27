import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { outboundMessage: { findFirst: vi.fn() } } }));

import { prisma } from "~/lib/db.server";
import { findLatestStaffingWelcome } from "../staffing-welcome.server";

const findFirst = vi.mocked(prisma.outboundMessage.findFirst);

beforeEach(() => vi.resetAllMocks());

describe("findLatestStaffingWelcome", () => {
  it("finds the newest sent welcome or repost for the cycle and project, never an edit", async () => {
    await findLatestStaffingWelcome("c1", "p1");
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        channel: "slack_channel",
        status: "Sent",
        slackEditTs: null,
        OR: [
          { dedupKey: "staffing.finalize_welcome:c1:p1" },
          { dedupKey: { startsWith: "staffing.finalize_welcome:c1:p1:repost:" } },
        ],
      },
      orderBy: { createdAt: "desc" },
      select: { target: true, slackTs: true, sentAt: true },
    });
  });

  it("returns what it finds", async () => {
    const row = { target: "C1", slackTs: "1.2", sentAt: new Date() };
    findFirst.mockResolvedValue(row as never);
    expect(await findLatestStaffingWelcome("c1", "p1")).toBe(row);
  });

  it("returns null when nothing was sent", async () => {
    findFirst.mockResolvedValue(null);
    expect(await findLatestStaffingWelcome("c1", "p1")).toBeNull();
  });
});
