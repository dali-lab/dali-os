import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { createFormSubmission } from "~/forms/lib/form-submission.server";
import { logPartnerActivity } from "./partner-activity.server";

export async function recordSurveyResponse(args: {
  link: { id: string; partnerOrgId: string; projectName: string };
  survey: { formId: string; versionId: string };
  answers: object;
  userId: string;
  contactId: string;
  request?: Request;
}): Promise<{ id: string }> {
  return withEvents(async (tx) => {
    const submission = await createFormSubmission(
      tx,
      {
        data: {
          formId: args.survey.formId,
          formVersionId: args.survey.versionId,
          userId: args.userId,
          answers: args.answers,
        },
        select: { id: true },
      },
      args.request,
    );
    await tx.projectPartner.update({
      where: { id: args.link.id },
      data: { surveySubmissionId: submission.id },
    });
    await logPartnerActivity(tx, {
      orgId: args.link.partnerOrgId,
      contactId: args.contactId,
      actorUserId: null,
      type: "SurveyReceived",
      body: args.link.projectName,
      metadata: { projectPartnerId: args.link.id },
    });
    await emit(tx, {
      type: "partner.survey.responded",
      entityId: args.link.id,
      actor: memberActor(args.userId),
      data: { partnerOrgId: args.link.partnerOrgId },
      request: args.request,
    });
    return submission;
  });
}
