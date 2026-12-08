import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/roles", async (orig) => ({
  ...(await orig<typeof import("~/lib/roles")>()),
  canManageStaffing: async () => true,
}));

import { prisma } from "~/lib/db.server";
import { createForm } from "~/forms/lib/form-page.server";
import { makeUser } from "../../../../integration/factories-misc";
import { loadExpectedRoster } from "../term-forms.server";
import { loadBidderIds, loadTermIntents } from "../bid-intent.server";
import { setOtherBidForms } from "../term-forms-actions.server";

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

describe("project bids against intent", () => {
  async function bidsTerm() {
    const core = await member();
    const term = await prisma.term.create({
      data: { code: "27W", year: 2027, season: "W", sortKey: 20271, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") },
    });
    const otherTerm = await prisma.term.create({
      data: { code: "26F", year: 2026, season: "F", sortKey: 20264, startDate: new Date("2026-09-14"), endDate: new Date("2026-11-25") },
    });
    const cycle = await prisma.staffingCycle.create({ data: { termId: term.id, name: "27W Staffing" } });
    const oldCycle = await prisma.staffingCycle.create({ data: { termId: otherTerm.id, name: "26F Staffing" } });
    const form = async (name: string) => {
      const f = await createForm({ name, createdById: core.id });
      const v = await prisma.formVersion.create({ data: { formId: f.id, versionNumber: 1, questions: [], createdById: core.id } });
      return { id: f.id, versionId: v.id };
    };
    const main = await form("Project Bids 27W");
    const engs = await form("ENGS 27W Project Bids");
    const binding = await prisma.staffingCycleFormBinding.create({
      data: { staffingCycleId: cycle.id, slot: "project-bids", formId: main.id, formVersionId: main.versionId, updatedById: core.id },
    });
    return { core, term, cycle, oldCycle, main, engs, binding };
  }

  it("unions the bound form with unclaimed responses to other bid forms, and saves the list", async () => {
    const { core, term, cycle, oldCycle, main, engs, binding } = await bidsTerm();
    const [ada, eve, ola] = [await member(), await member(), await member()];
    await prisma.formSubmission.createMany({
      data: [
        { formId: main.id, formVersionId: main.versionId, userId: ada.id, staffingCycleId: cycle.id, slot: "project-bids", answers: {} },
        { formId: engs.id, formVersionId: engs.versionId, userId: eve.id, answers: {} },
        { formId: engs.id, formVersionId: engs.versionId, userId: eve.id, answers: {} },
        { formId: engs.id, formVersionId: engs.versionId, userId: ola.id, staffingCycleId: oldCycle.id, slot: "project-bids", answers: {} },
        { formId: engs.id, formVersionId: engs.versionId, userId: null, answers: {} },
      ],
    });

    const saved = await setOtherBidForms({ actorId: core.id, termId: term.id, formIds: [engs.id] });
    expect(saved).toEqual({ ok: true, otherBidFormIds: [engs.id] });
    const row = await prisma.staffingCycleFormBinding.findUniqueOrThrow({ where: { id: binding.id } });
    expect(row.otherBidFormIds).toEqual([engs.id]);

    const bidders = await loadBidderIds({ cycleId: cycle.id, otherBidFormIds: row.otherBidFormIds });
    expect([...bidders].sort()).toEqual([ada.id, eve.id].sort());
  });

  it("refuses a form another term is bound to", async () => {
    const { core, term, oldCycle, engs } = await bidsTerm();
    await prisma.staffingCycleFormBinding.create({
      data: { staffingCycleId: oldCycle.id, slot: "project-bids", formId: engs.id, updatedById: core.id },
    });
    expect(await setOtherBidForms({ actorId: core.id, termId: term.id, formIds: [engs.id] })).toMatchObject({ ok: false, status: 400 });
  });

  it("reads each member's latest intent for the term across cycles", async () => {
    const { term, cycle, oldCycle } = await bidsTerm();
    const ada = await member();
    await prisma.intentToWork.create({ data: { userId: ada.id, staffingCycleId: oldCycle.id, termId: term.id, status: "Returning" } });
    await new Promise((r) => setTimeout(r, 5));
    await prisma.intentToWork.create({ data: { userId: ada.id, staffingCycleId: cycle.id, termId: term.id, status: "Off" } });
    expect(Object.fromEntries(await loadTermIntents(term.id))).toEqual({ [ada.id]: "no" });
  });
});
