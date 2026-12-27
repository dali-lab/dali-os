import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), currentTermMemberWhere: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { remindMemberCe } from "../ce-credits.server";

const db = prisma as any;
const MEMBER = { id: "u1", firstName: "Ada", lastName: "L", photoUrl: null, membershipStatus: "Active", adminMembership: null };
const remind = () => remindMemberCe({ userId: "u1", term: { id: "t1", code: "26F" }, actorId: "core1" });

beforeEach(() => {
  vi.resetAllMocks();
  db.user.findUnique.mockResolvedValue(MEMBER);
  db.cECredit.findMany.mockResolvedValue([]);
  db.cEReflection.findMany.mockResolvedValue([]);
  db.cETermOverride.findMany.mockResolvedValue([]);
});

describe("remindMemberCe", () => {
  it("sends one member their next step, linked to that term's credit", async () => {
    expect(await remind()).toBe(true);
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      eventType: "education.ce_reminder",
      createdByUserId: "core1",
      message: { vars: { itemTitle: "26F" } },
      recipients: [
        {
          userId: "u1",
          link: "/education/ce-credit?term=t1",
          vars: { itemDetail: "Attend a workshop or miniseries session, then write a short reflection." },
        },
      ],
    });
  });

  it("sends nothing to an alum or full-time staff, who need no credit", async () => {
    db.user.findUnique.mockResolvedValueOnce({ ...MEMBER, membershipStatus: "Alumni" });
    expect(await remind()).toBe(false);
    db.user.findUnique.mockResolvedValueOnce({ ...MEMBER, adminMembership: { isStaff: true } });
    expect(await remind()).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });
});
