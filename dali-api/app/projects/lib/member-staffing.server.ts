import { prisma } from "~/lib/db.server";
import type { Slot } from "./form-slots";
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

// Core's rows decide what is open, so "Done" here and "responded" there agree.
export async function listMemberStaffingForms(userId: string): Promise<MemberStaffingForm[]> {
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
