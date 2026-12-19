import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { resolvedClassNotificationIds } from "~/lib/class-notification-state.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const session = (room: string) => ({
  days: [1],
  startMin: 610,
  endMin: 675,
  isXHour: false,
  building: "Kemeny",
  room,
  startDate: null,
  endDate: null,
});
const meeting = (location: string) => ({ kind: "main", days: [1], startMin: 610, endMin: 675, location });
const change = (id: string, memberClassId: string) => ({ id, eventType: "class.schedule_changed", memberClassId, termId: null });
const reminder = (id: string, termId: string) => ({ id, eventType: "class.add_reminder", memberClassId: null, termId });

beforeEach(() => {
  vi.clearAllMocks();
  db.courseOffering.findMany.mockResolvedValue([{ termId: "t1", crn: "1", sessions: [session("105")] }]);
  db.memberClass.findMany.mockResolvedValue([]);
  db.memberClassTermOptOut.findMany.mockResolvedValue([]);
});

describe("resolvedClassNotificationIds", () => {
  it("hides a change card once the class matches the section", async () => {
    db.memberClass.findMany.mockResolvedValue([
      { id: "c-match", termId: "t1", offeringCrn: "1", meetings: [meeting("Kemeny 105")], keptOfferingFingerprint: null },
      { id: "c-open", termId: "t1", offeringCrn: "1", meetings: [meeting("Kemeny 008")], keptOfferingFingerprint: null },
    ]);
    const out = await resolvedClassNotificationIds("u1", [change("n1", "c-match"), change("n2", "c-open")]);
    expect([...out]).toEqual(["n1"]);
  });

  it("hides a change card once the member kept that version", async () => {
    db.memberClass.findMany.mockResolvedValueOnce([
      { id: "c", termId: "t1", offeringCrn: "1", meetings: [meeting("Kemeny 008")], keptOfferingFingerprint: null },
    ]);
    expect((await resolvedClassNotificationIds("u1", [change("n1", "c")])).size).toBe(0);

    const { offeringFingerprint } = await import("~/lib/class-pending-change.server");
    db.memberClass.findMany.mockResolvedValueOnce([
      { id: "c", termId: "t1", offeringCrn: "1", meetings: [meeting("Kemeny 008")], keptOfferingFingerprint: offeringFingerprint([session("105")]) },
    ]);
    expect([...(await resolvedClassNotificationIds("u1", [change("n1", "c")]))]).toEqual(["n1"]);
  });

  it("hides a change card for a class that was deleted", async () => {
    expect([...(await resolvedClassNotificationIds("u1", [change("n1", "gone")]))]).toEqual(["n1"]);
  });

  it("hides an add-classes card once the term has a class or an opt-out", async () => {
    db.memberClass.findMany.mockResolvedValue([{ termId: "t1" }]);
    db.memberClassTermOptOut.findMany.mockResolvedValue([{ termId: "t2" }]);
    const out = await resolvedClassNotificationIds("u1", [reminder("n1", "t1"), reminder("n2", "t2"), reminder("n3", "t3")]);
    expect([...out].sort()).toEqual(["n1", "n2"]);
  });

  it("ignores other notifications and queries nothing for them", async () => {
    const out = await resolvedClassNotificationIds("u1", [{ id: "x", eventType: "task.assigned", memberClassId: null, termId: null }]);
    expect(out.size).toBe(0);
    expect(db.memberClass.findMany).not.toHaveBeenCalled();
  });
});
