import type { Route } from "./+types/api.my-interview";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { findApplicantScheduledInterview } from "~/hiring/lib/applicant-interview.server";

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  return withCors(request, Response.json(await findApplicantScheduledInterview(auth.user.sub)));
}
