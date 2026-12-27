import { prisma } from "~/lib/db.server";
import type { Slot } from "./form-slots";
import { buildSubmissionView } from "./submission-view.server";
import { listOpenSlotForms } from "./term-forms.server";

export type MemberStaffingForm = {
  slot: Slot;
  slotLabel: string;
  formName: string;
  fillLink: string; // /forms/fill/:token (same link as the My tasks tile)
  submitted: boolean;
  submittedAt: string | null;
  closesAt?: string | null;
  /** The member's answers, only when the caller asked for them. */
  response?: { answers: Array<{ label: string; value: string }>; detailHref: string };
};

// Core's rows decide what is open, so "Done" here and "responded" there agree.
export async function listMemberStaffingForms(
  userId: string,
  { withResponses = false }: { withResponses?: boolean } = {},
): Promise<MemberStaffingForm[]> {
  const open = await listOpenSlotForms();
  return Promise.all(
    open.map(async (f) => {
      const last = await prisma.formSubmission.findFirst({
        where: { staffingCycleId: f.cycleId, slot: f.slot, userId },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, formId: true },
      });
      const view =
        withResponses && last
          ? await buildSubmissionView({ cycleIds: [f.cycleId], slot: f.slot, formId: last.formId, userId })
          : null;
      const row = view?.rows[0];
      return {
        slot: f.slot,
        slotLabel: f.slotLabel,
        formName: f.formName,
        fillLink: `/forms/fill/${f.publicToken}`,
        submitted: last !== null,
        submittedAt: last?.createdAt.toISOString() ?? null,
        closesAt: f.closesAt,
        ...(row
          ? {
              response: {
                answers: row.detailFields
                  .filter((d) => d.source === "question")
                  .map((d) => ({ label: d.label, value: d.value })),
                detailHref: `/core/term-forms/${f.slot}`,
              },
            }
          : {}),
      };
    }),
  );
}
