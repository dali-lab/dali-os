import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { loadApplicationTracker } from "~/hiring/lib/application-tracker.server";

const db = prisma as any;

function da(id: string, feedbackRequest: unknown) {
  return {
    id,
    domainId: id,
    domain: { name: id },
    submittedAt: new Date("2026-10-01"),
    closureReason: null,
    decisions: [{ stage: "Released", type: "Rejected", interviewRoundId: null }],
    interviews: [],
    feedbackRequest,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.interviewConfig = { findMany: vi.fn().mockResolvedValue([]) };
  db.applicationCycle = { findUnique: vi.fn().mockResolvedValue({ closeDate: null }) };
  db.domainApplicationCycle = { findMany: vi.fn().mockResolvedValue([]) };
  db.application = {
    findFirst: vi.fn().mockResolvedValue({
      id: "app-1",
      statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2026-10-01") }],
      domainApplications: [
        da("a", null),
        da("b", { requestedAt: new Date("2026-12-10T15:00:00Z"), answeredAt: null }),
        da("c", { requestedAt: new Date("2026-12-10T15:00:00Z"), answeredAt: new Date("2026-12-12T15:00:00Z") }),
      ],
    }),
  };
});

describe("loadApplicationTracker feedback requests", () => {
  it("loads each role's feedback request", async () => {
    await loadApplicationTracker("u1", "c1", "Completed");
    const include = db.application.findFirst.mock.calls[0][0].include.domainApplications.include;
    expect(include.feedbackRequest).toEqual({ select: { requestedAt: true, answeredAt: true } });
  });

  it("maps the request state per role", async () => {
    const { domainApplications } = await loadApplicationTracker("u1", "c1", "Completed");
    expect(domainApplications.map((d) => d.feedbackRequest)).toEqual([
      null,
      { requestedAt: "2026-12-10T15:00:00.000Z", answeredAt: null },
      { requestedAt: "2026-12-10T15:00:00.000Z", answeredAt: "2026-12-12T15:00:00.000Z" },
    ]);
  });
});
