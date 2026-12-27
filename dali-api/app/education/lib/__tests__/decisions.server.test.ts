import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/education/lib/notifications.server", () => ({
  notifyApplicationStatus: vi.fn(),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  decideApplication,
  withdrawApplication,
  moveWaitlistEntry,
} from "~/education/lib/decisions.server";
import { notifyApplicationStatus } from "~/education/lib/notifications.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
> & {
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
};

function appRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "app-1",
    status: "Submitted",
    waitlistRank: null,
    offeringId: "off-1",
    offering: { capacity: 2, registrationClosesAt: new Date(Date.now() + 86_400_000) },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
    typeof fn === "function"
      ? (fn as (tx: unknown) => Promise<unknown>)(mockPrisma)
      : Promise.all(fn as Promise<unknown>[]),
  );
  vi.mocked(notifyApplicationStatus).mockResolvedValue(undefined as never);
  mockPrisma.$queryRaw.mockResolvedValue([]);
  mockPrisma.educationApplication.count.mockResolvedValue(0);
  mockPrisma.educationApplication.findFirst.mockResolvedValue(null);
  mockPrisma.educationApplication.update.mockResolvedValue({});
  mockPrisma.educationApplication.updateMany.mockResolvedValue({ count: 0 });
});

describe("decideApplication", () => {
  it("approves within capacity and stamps the reviewer", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    mockPrisma.educationApplication.count.mockResolvedValue(1);

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Approved",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ ok: true, status: "Approved" });
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app-1" },
        data: expect.objectContaining({
          status: "Approved",
          reviewedBy: "core-1",
        }),
      }),
    );
    expect(notifyApplicationStatus).toHaveBeenCalledWith("app-1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.application.decided",
      entityId: "app-1",
      actor: { kind: "member", userId: "core-1" },
      data: { offeringId: "off-1", from: "Submitted", to: "Approved" },
      request: undefined,
    });
  });

  it("hard-blocks approval at capacity", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    mockPrisma.educationApplication.count.mockResolvedValue(2); // full (cap 2)

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Approved",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ status: 400 });
    expect(mockPrisma.educationApplication.update).not.toHaveBeenCalled();
    expect(notifyApplicationStatus).not.toHaveBeenCalled();
  });

  it("assigns the next FIFO rank when waitlisting", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    mockPrisma.educationApplication.findFirst.mockResolvedValue({ waitlistRank: 3 });

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Waitlisted",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ ok: true, status: "Waitlisted" });
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "Waitlisted", waitlistRank: 4 }),
      }),
    );
  });

  it("promotes the front of the waitlist when an approved seat frees up", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(
      appRow({ status: "Approved" }),
    );
    // Inside promoteFromWaitlist: seat count post-withdrawal, then the queue head.
    mockPrisma.educationApplication.count.mockResolvedValue(1);
    mockPrisma.educationApplication.findFirst.mockResolvedValue({
      id: "app-2",
      waitlistRank: 1,
    });

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Withdrawn",
      actorId: "user-1",
    });

    expect(res).toMatchObject({ ok: true, promotedApplicationId: "app-2" });
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app-2" },
        data: { status: "Approved", waitlistRank: null },
      }),
    );
    expect(notifyApplicationStatus).toHaveBeenCalledWith("app-2", { promoted: true });
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).toEqual([
      "education.application.decided",
      "education.waitlist.promoted",
    ]);
    expect(vi.mocked(emit).mock.calls[1][1]).toMatchObject({
      entityId: "app-2",
      actor: { kind: "member", userId: "user-1" },
      data: { offeringId: "off-1", freedByApplicationId: "app-1" },
    });
  });

  it("leaves a freed seat for the instructor once registration has closed", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(
      appRow({ status: "Approved", offering: { capacity: 2, registrationClosesAt: new Date(Date.now() - 60_000) } }),
    );
    mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app-2", waitlistRank: 1 });

    const res = await decideApplication({ applicationId: "app-1", offeringId: "off-1", status: "Withdrawn", actorId: "user-1" });

    expect(res).toMatchObject({ ok: true, promotedApplicationId: null });
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledTimes(1);
    expect(notifyApplicationStatus).toHaveBeenCalledExactlyOnceWith("app-1");
  });

  it("emits nothing and notifies nobody when the capacity guard rolls the decision back", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    mockPrisma.educationApplication.count.mockResolvedValue(2);
    await decideApplication({ applicationId: "app-1", offeringId: "off-1", status: "Approved", actorId: "core-1" });
    expect(emit).not.toHaveBeenCalled();
    expect(notifyApplicationStatus).not.toHaveBeenCalled();
  });

  it("emits nothing when the status write throws", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    mockPrisma.educationApplication.count.mockResolvedValue(0);
    mockPrisma.educationApplication.update.mockRejectedValueOnce(new Error("db"));
    await expect(
      decideApplication({ applicationId: "app-1", offeringId: "off-1", status: "Approved", actorId: "core-1" }),
    ).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyApplicationStatus).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      educationApplication: { count: vi.fn().mockResolvedValue(0), update: vi.fn() },
    };
    await decideApplication(
      { applicationId: "app-1", offeringId: "off-1", status: "Approved", actorId: "core-1" },
      tx as never,
    );
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "education.application.decided" }));
  });

  it("demotes an approved seat to the waitlist and promotes the next in line", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(
      appRow({ status: "Approved" }),
    );
    mockPrisma.educationApplication.count.mockResolvedValue(1); // a seat frees post-demote
    mockPrisma.educationApplication.findFirst
      .mockResolvedValueOnce({ waitlistRank: 1 }) // nextWaitlistRank → demoted parks at rank 2
      .mockResolvedValueOnce({ id: "app-2", waitlistRank: 1 }); // promote head (excludes app-1)

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Waitlisted",
      actorId: "core-1",
    });

    expect(res).toMatchObject({
      ok: true,
      status: "Waitlisted",
      promotedApplicationId: "app-2",
    });
    // The demoted applicant goes to the back of the queue...
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app-1" },
        data: expect.objectContaining({ status: "Waitlisted", waitlistRank: 2 }),
      }),
    );
    // ...and the front is pulled into the freed seat, excluding the demotee.
    expect(mockPrisma.educationApplication.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "Waitlisted",
          id: { not: "app-1" },
        }),
      }),
    );
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app-2" },
        data: { status: "Approved", waitlistRank: null },
      }),
    );
    expect(notifyApplicationStatus).toHaveBeenCalledWith("app-2", { promoted: true });
  });

  it("doesn't re-promote a demoted applicant who is alone on the waitlist", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(
      appRow({ status: "Approved" }),
    );
    mockPrisma.educationApplication.count.mockResolvedValue(1);
    // findFirst returns null for both nextWaitlistRank and the promote head.
    mockPrisma.educationApplication.findFirst.mockResolvedValue(null);

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Waitlisted",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ ok: true, promotedApplicationId: null });
    expect(notifyApplicationStatus).toHaveBeenCalledWith("app-1");
    expect(notifyApplicationStatus).not.toHaveBeenCalledWith("app-1", { promoted: true });
  });

  it("compacts ranks behind a departing waitlister", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(
      appRow({ status: "Waitlisted", waitlistRank: 2 }),
    );

    await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Rejected",
      actorId: "core-1",
    });

    expect(mockPrisma.educationApplication.updateMany).toHaveBeenCalledWith({
      where: {
        offeringId: "off-1",
        status: "Waitlisted",
        waitlistRank: { gt: 2 },
      },
      data: { waitlistRank: { decrement: 1 } },
    });
  });

  it("refuses to act on an application from another offering", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "other-offering",
      status: "Approved",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ status: 404 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(notifyApplicationStatus).not.toHaveBeenCalled();
  });

  it("no-ops when the status is unchanged", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(
      appRow({ status: "Approved" }),
    );

    const res = await decideApplication({
      applicationId: "app-1",
      offeringId: "off-1",
      status: "Approved",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ ok: true });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("moveWaitlistEntry", () => {
  it("swaps ranks with the neighbour when moving up", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Waitlisted",
      offeringId: "off-1",
      waitlistRank: 3,
    });
    mockPrisma.educationApplication.findFirst.mockResolvedValue({
      id: "app-2",
      waitlistRank: 2,
    });

    const res = await moveWaitlistEntry({
      applicationId: "app-1",
      offeringId: "off-1",
      direction: "up",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ ok: true });
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "app-1" }, data: { waitlistRank: 2 } }),
    );
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "app-2" }, data: { waitlistRank: 3 } }),
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.waitlist.reordered",
      entityId: "app-1",
      actor: { kind: "member", userId: "core-1" },
      data: { offeringId: "off-1", direction: "up" },
      request: undefined,
    });
  });

  it("is a no-op at the top of the list", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Waitlisted",
      offeringId: "off-1",
      waitlistRank: 1,
    });
    mockPrisma.educationApplication.findFirst.mockResolvedValue(null); // nobody above

    const res = await moveWaitlistEntry({
      applicationId: "app-1",
      offeringId: "off-1",
      direction: "up",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ ok: true });
    expect(mockPrisma.educationApplication.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses to reorder a non-waitlisted application", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Approved",
      offeringId: "off-1",
    });

    const res = await moveWaitlistEntry({
      applicationId: "app-1",
      offeringId: "off-1",
      direction: "down",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ status: 400 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to reorder an application from another offering", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Waitlisted",
      offeringId: "off-1",
      waitlistRank: 1,
    });

    const res = await moveWaitlistEntry({
      applicationId: "app-1",
      offeringId: "other-offering",
      direction: "up",
      actorId: "core-1",
    });

    expect(res).toMatchObject({ status: 404 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("withdrawApplication", () => {
  it("refuses to withdraw an already-closed application", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Rejected",
    });

    const res = await withdrawApplication({ userId: "user-1", offeringId: "off-1" });

    expect(res).toMatchObject({ status: 400 });
  });

  it("refuses an enrolled student once the first session has started", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Approved",
      offering: { startsAt: new Date(Date.now() - 60_000), closedOutAt: null },
    });
    expect(await withdrawApplication({ userId: "user-1", offeringId: "off-1" })).toEqual({
      error: "Contact the instructor to drop this course.",
      status: 400,
    });
    expect(mockPrisma.educationApplication.update).not.toHaveBeenCalled();
  });

  it("lets a waitlisted student withdraw after the course starts, but not after close-out", async () => {
    const started = new Date(Date.now() - 60_000);
    mockPrisma.educationApplication.findUnique
      .mockResolvedValueOnce({ id: "app-1", status: "Waitlisted", offering: { startsAt: started, closedOutAt: null } })
      .mockResolvedValueOnce(appRow({ status: "Waitlisted", waitlistRank: 1 }));
    expect(await withdrawApplication({ userId: "user-1", offeringId: "off-1" })).toMatchObject({ ok: true, status: "Withdrawn" });

    mockPrisma.educationApplication.findUnique.mockResolvedValueOnce({
      id: "app-1",
      status: "Submitted",
      offering: { startsAt: started, closedOutAt: new Date() },
    });
    expect(await withdrawApplication({ userId: "user-1", offeringId: "off-1" })).toEqual({ error: "This course is closed.", status: 400 });
  });

  it("keeps the original reviewer when the applicant withdraws", async () => {
    mockPrisma.educationApplication.findUnique
      .mockResolvedValueOnce({ id: "app-1", status: "Approved", offering: { startsAt: null, closedOutAt: null } })
      .mockResolvedValueOnce(appRow({ status: "Approved" }));
    await withdrawApplication({ userId: "user-1", offeringId: "off-1" });
    const data = mockPrisma.educationApplication.update.mock.calls[0][0].data;
    expect(data).toEqual({ status: "Withdrawn", waitlistRank: null });
  });

  it("stamps the reviewer when a manager withdraws an application", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    await decideApplication({ applicationId: "app-1", offeringId: "off-1", status: "Withdrawn", actorId: "core-1" });
    expect(mockPrisma.educationApplication.update.mock.calls[0][0].data).toMatchObject({ reviewedBy: "core-1" });
  });
});

describe("withdrawApplication events", () => {
  it("emits application.withdrawn, not decided, for a self-withdrawal", async () => {
    mockPrisma.educationApplication.findUnique
      .mockResolvedValueOnce({ id: "app-1", status: "Submitted", offering: { startsAt: null, closedOutAt: null } })
      .mockResolvedValueOnce(appRow());
    const request = new Request("http://x");
    const res = await withdrawApplication({ userId: "user-1", offeringId: "off-1", request });
    expect(res).toMatchObject({ ok: true, status: "Withdrawn" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.application.withdrawn",
      entityId: "app-1",
      actor: { kind: "member", userId: "user-1" },
      data: { offeringId: "off-1", from: "Submitted" },
      request,
    });
  });

  it("a manager setting Withdrawn is a decision, not a self-withdrawal", async () => {
    mockPrisma.educationApplication.findUnique.mockResolvedValue(appRow());
    await decideApplication({ applicationId: "app-1", offeringId: "off-1", status: "Withdrawn", actorId: "core-1" });
    expect(vi.mocked(emit).mock.calls[0][1].type).toBe("education.application.decided");
  });
});
