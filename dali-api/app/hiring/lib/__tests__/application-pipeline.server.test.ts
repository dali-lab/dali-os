import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { inReviewWhere, notWithdrawnWhere, unsubmittedWhere } from "~/hiring/lib/application-pipeline.server";

const findMany = vi.mocked(prisma.applicationStatusUpdate.findMany);
const scope = { applicationCycleId: "c1" };
const rows = (applicationId: string, ...statuses: string[]) =>
  statuses.map((newStatus, i) => ({ applicationId, newStatus, createdAt: new Date(Date.UTC(2026, 0, i + 1)) }));

beforeEach(() => {
  findMany.mockReset();
  findMany.mockResolvedValue([
    ...rows("gone", "Submitted", "Withdrawn"),
    ...rows("draft", "Submitted", "Withdrawn", "Draft"),
    ...rows("back", "Submitted", "Withdrawn", "Draft", "Submitted"),
  ] as never);
});

describe("application pipeline filters", () => {
  it.each([
    ["inReviewWhere", inReviewWhere, ["back"]],
    ["notWithdrawnWhere", notWithdrawnWhere, ["draft", "back"]],
    ["unsubmittedWhere", unsubmittedWhere, ["draft"]],
  ])("%s adds back only the applications that belong", async (_name, where, ids) => {
    expect(await where(scope)).toEqual({ AND: [scope, { OR: [expect.any(Object), { id: { in: ids } }] }] });
  });

  it("looks up reopened applications inside the scope only", async () => {
    await inReviewWhere(scope);
    expect(findMany.mock.calls[0]![0]!.where).toEqual({
      application: { AND: [scope, { statusUpdates: { some: { newStatus: "Withdrawn" } } }] },
    });
  });

  it("stays a plain filter when nothing was reopened", async () => {
    findMany.mockResolvedValue(rows("gone", "Submitted", "Withdrawn") as never);
    expect(await notWithdrawnWhere(scope)).toEqual({ ...scope, statusUpdates: { none: { newStatus: "Withdrawn" } } });
  });
});
