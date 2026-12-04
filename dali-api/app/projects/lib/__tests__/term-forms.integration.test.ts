import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { createForm } from "~/forms/lib/form-page.server";
import { makeUser } from "../../../../integration/factories-misc";
import { loadExpectedRoster } from "../term-forms.server";

async function member(over: { status?: "Active" | "Alumni"; staff?: boolean; dali?: boolean } = {}) {
  const user = await makeUser();
  if (over.dali !== false) await prisma.dALIMember.create({ data: { userId: user.id } });
  if (over.status === "Alumni") await prisma.user.update({ where: { id: user.id }, data: { membershipStatus: "Alumni" } });
  if (over.staff !== undefined) {
    await prisma.adminMembership.create({ data: { userId: user.id, isStaff: over.staff } });
  }
  return user;
}

describe("expected roster", () => {
  it("includes active members and Core admins who aren't staff, and leaves out alumni, staff and non-members", async () => {
    const active = await member();
    const adminNotStaff = await member({ staff: false });
    await member({ staff: true });
    await member({ status: "Alumni" });
    await member({ dali: false });

    const ids = await loadExpectedRoster();

    expect([...ids].sort()).toEqual([active.id, adminNotStaff.id].sort());
  });
});

describe("term forms columns", () => {
  it("stores binding dates and the expected snapshot, and a dismissal with its reviewer", async () => {
    const core = await member();
    const ada = await member();
    const term = await prisma.term.create({
      data: { code: "27W", year: 2027, season: "W", sortKey: 20271, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") },
    });
    const cycle = await prisma.staffingCycle.create({ data: { termId: term.id, name: "27W Staffing" } });
    const form = await createForm({ name: "Level up", createdById: core.id });
    const version = await prisma.formVersion.create({
      data: { formId: form.id, versionNumber: 1, questions: [], createdById: core.id },
    });

    const openedAt = new Date("2026-12-02T10:00:00Z");
    const binding = await prisma.staffingCycleFormBinding.create({
      data: { staffingCycleId: cycle.id, slot: "level-up", formId: form.id, formVersionId: version.id, updatedById: core.id },
    });
    expect(binding.openedAt).toBeNull();
    expect(binding.closedAt).toBeNull();
    expect(binding.expectedUserIds).toEqual([]);
    const closed = await prisma.staffingCycleFormBinding.update({
      where: { id: binding.id },
      data: { openedAt, closedAt: new Date("2026-12-13T10:00:00Z"), expectedUserIds: [ada.id, core.id] },
    });
    expect(closed.openedAt).toEqual(openedAt);
    expect(closed.expectedUserIds).toEqual([ada.id, core.id]);

    const submission = await prisma.formSubmission.create({
      data: { formId: form.id, formVersionId: version.id, userId: ada.id, staffingCycleId: cycle.id, slot: "level-up", answers: {} },
    });
    expect(submission.reviewedAt).toBeNull();
    const reviewedAt = new Date("2026-12-05T09:00:00Z");
    const dismissed = await prisma.formSubmission.update({
      where: { id: submission.id },
      data: { reviewedAt, reviewedById: core.id },
    });
    expect(dismissed.reviewedById).toBe(core.id);

  });
});
