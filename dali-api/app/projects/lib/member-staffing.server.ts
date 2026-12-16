import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { isFeatureSwitchedOn } from "~/lib/feature-flags.server";
import { SLOTS, type Slot } from "./form-slots";
import { listOpenSlotForms } from "./term-forms.server";

export type MemberStaffingForm = {
  slot: Slot;
  slotLabel: string;
  formName: string;
  fillLink: string; // /forms/fill/:token (same link as the My Tasks tile)
  submitted: boolean;
  submittedAt: string | null;
  closesAt?: string | null;
};

// Rounds a member can still act on: the current term's and the one after it,
// since bidding for the next term runs during this one.
async function liveRoundTermIds(request?: Request): Promise<string[]> {
  const term = await currentTerm(request);
  if (!term) return [];
  const next = await prisma.term.findFirst({
    where: { sortKey: { gt: term.sortKey } },
    orderBy: { sortKey: "asc" },
    select: { id: true },
  });
  return next ? [term.id, next.id] : [term.id];
}

// Within the live rounds, the newest binding wins: Core rebinding a slot is what
// opens a new round, and bidding for term N+1 runs during term N.
export async function listMemberStaffingForms(
  userId: string,
  request?: Request,
): Promise<MemberStaffingForm[]> {
  if (await isFeatureSwitchedOn("core-term-forms", request)) return listOpenTermForms(userId);
  const termIds = await liveRoundTermIds(request);
  if (termIds.length === 0) return [];
  const out: MemberStaffingForm[] = [];
  for (const slot of Object.keys(SLOTS) as Slot[]) {
    // Only surface forms a member can actually open & submit, and let the
    // filter pick the round: the newest binding to a published, fillable form.
    const binding = await prisma.staffingCycleFormBinding.findFirst({
      where: {
        slot,
        staffingCycle: { termId: { in: termIds } },
        form: { published: true, publicToken: { not: null } },
      },
      orderBy: [{ staffingCycle: { term: { sortKey: "desc" } } }, { updatedAt: "desc" }],
      select: {
        staffingCycleId: true,
        form: { select: { name: true, publicToken: true } },
      },
    });
    if (!binding?.form.publicToken) continue;

    // Scoped to the binding's own cycle, so a submission counts only against
    // the round it was made in. Scoped to this member only — the member page
    // must never surface another member's submissions (CLAUDE.md role-check
    // discipline).
    const last = await prisma.formSubmission.findFirst({
      where: { staffingCycleId: binding.staffingCycleId, slot, userId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });

    out.push({
      slot,
      slotLabel: SLOTS[slot],
      formName: binding.form.name,
      fillLink: `/forms/fill/${binding.form.publicToken}`,
      submitted: last !== null,
      submittedAt: last?.createdAt.toISOString() ?? null,
    });
  }
  return out;
}

// Core's rows decide what is open, so "Done" here and "responded" there agree.
async function listOpenTermForms(userId: string): Promise<MemberStaffingForm[]> {
  const open = await listOpenSlotForms();
  return Promise.all(
    open.map(async (f) => {
      const last = await prisma.formSubmission.findFirst({
        where: { staffingCycleId: f.cycleId, slot: f.slot, userId },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      return {
        slot: f.slot,
        slotLabel: f.slotLabel,
        formName: f.formName,
        fillLink: `/forms/fill/${f.publicToken}`,
        submitted: last !== null,
        submittedAt: last?.createdAt.toISOString() ?? null,
        closesAt: f.closesAt,
      };
    }),
  );
}
