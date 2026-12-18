import type { Route } from "./+types/api.domain-applications.$id.full-context";
import { requireAuth } from "~/lib/auth";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { formAnswerRows } from "~/forms/lib/answer-rows.server";
import { presignAnswerRows } from "~/hiring/lib/presign";
import type { Question } from "~/types";
import {
  applicationContextAccess,
  buildApplicationContext,
  findApplicationForContext,
} from "~/hiring/lib/application-full-context.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const da = await findApplicationForContext(params.id, { latestInterviewOnly: true });
  if (!da) return Response.json({ error: "Not found" }, { status: 404 });

  const access = await applicationContextAccess(auth.user.sub, da, request);
  if (!access.ok) return Response.json({ error: "Forbidden" }, { status: 403 });

  const gate = await requireApiSignedOrForbidden(auth.user.sub, da.application.applicationCycleId);
  if (gate) return gate;

  const [context, generalRows, challengeRows] = await Promise.all([
    buildApplicationContext(da, access.canSeeLeadsOnly),
    formAnswerRows(
      (da.application.applicationFormVersion?.questions as unknown as Question[] | undefined) ?? [],
      (da.application.answers as Record<string, unknown> | null) ?? {},
    ).then(presignAnswerRows),
    formAnswerRows(
      (da.challengeFormVersion?.questions as unknown as Question[] | undefined) ?? [],
      (da.answers as Record<string, unknown> | null) ?? {},
    ).then(presignAnswerRows),
  ]);

  return Response.json({
    ...context,
    domainApplication: { ...context.domainApplication, answerRows: challengeRows },
    application: { ...context.application, answerRows: generalRows },
  });
}
