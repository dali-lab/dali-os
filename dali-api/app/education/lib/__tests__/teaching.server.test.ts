import { beforeEach, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    educationOffering: { findMany: vi.fn() },
    educationApplication: { groupBy: vi.fn() },
    educationSession: { findMany: vi.fn() },
    term: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/education/lib/access.server", () => ({
  manageableOfferingIds: vi.fn(async () => ["o1", "o2"]),
}));

import { prisma } from "~/lib/db.server";
import { listTeaching } from "~/education/lib/offerings.server";

const offering = (id: string) => ({
  id,
  type: "Miniseries",
  title: id,
  iconEmoji: null,
  coverUrl: null,
  capacity: 10,
  status: "Published",
  registrationOpensAt: new Date("2026-01-01"),
  registrationClosesAt: new Date("2026-02-01"),
  startsAt: null,
  endsAt: null,
  closedOutAt: null,
  requiresReview: true,
  applicationFormId: null,
  instructors: [],
  sessions: [],
  _count: { sessions: 3 },
});
const past = (id: string, offeringId: string, sequence: number, attendances: number) => ({ id, offeringId, sequence, _count: { attendances } });

beforeEach(() => {
  vi.mocked(prisma.educationOffering.findMany).mockResolvedValue([offering("o1"), offering("o2")] as never);
  vi.mocked(prisma.educationApplication.groupBy).mockResolvedValue([] as never);
});

it("points at the first past session with no attendance, and at none when all are marked", async () => {
  vi.mocked(prisma.educationSession.findMany).mockResolvedValue([
    past("s1", "o1", 1, 4),
    past("s2", "o1", 2, 0),
    past("s3", "o1", 3, 0),
    past("t1", "o2", 1, 2),
  ] as never);
  const rows = await listTeaching("u1");
  expect(rows.map((r) => [r.id, r.pastSessionCount, r.unmarkedPastSession])).toEqual([
    ["o1", 3, { id: "s2", sequence: 2 }],
    ["o2", 1, null],
  ]);
});
