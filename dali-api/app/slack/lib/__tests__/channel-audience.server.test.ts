import { expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { coreAndAdminCandidates, SLACK_INVITE_SELECT } from "../channel-audience.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

it("returns the term's Core and every admin", async () => {
  mockPrisma.coreAssignment = { findMany: vi.fn().mockResolvedValue([{ user: { id: "core" } }]) };
  mockPrisma.adminMembership = { findMany: vi.fn().mockResolvedValue([{ user: { id: "admin" } }]) };

  expect(await coreAndAdminCandidates("t-27w")).toEqual([{ id: "core" }, { id: "admin" }]);
  const select = { user: { select: SLACK_INVITE_SELECT } };
  expect(mockPrisma.coreAssignment.findMany).toHaveBeenCalledWith({ where: { termId: "t-27w" }, select });
  expect(mockPrisma.adminMembership.findMany).toHaveBeenCalledWith({ select });
});
