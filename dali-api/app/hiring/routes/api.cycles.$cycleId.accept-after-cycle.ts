import type { Route } from "./+types/api.cycles.$cycleId.accept-after-cycle";
import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { acceptAfterCycle, loadAcceptForm, lookupApplicant } from "~/hiring/lib/post-cycle-accept.server";

async function gate(request: Request, cycleId: string) {
  const auth = await requireAuth(request);
  if (!auth.ok) return { response: auth.response };
  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  if (!roles.isCore || !(await isFeatureEnabled("accept-after-cycle", userId, roles, request))) {
    return { response: Response.json({ error: "Forbidden" }, { status: 403 }) };
  }
  const unsigned = await requireApiSignedOrForbidden(userId, cycleId);
  if (unsigned) return { response: unsigned };
  return { userId };
}

const record = (v: unknown): Record<string, string> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"))
    : {};
const text = (v: unknown): string => (typeof v === "string" ? v : "");

export async function loader({ request, params }: Route.LoaderArgs) {
  const g = await gate(request, params.cycleId);
  if ("response" in g) return g.response;
  const email = new URL(request.url).searchParams.get("email");
  if (email !== null) {
    return Response.json({ applicant: await lookupApplicant(params.cycleId, email) });
  }
  const form = await loadAcceptForm(params.cycleId);
  if (!form) return Response.json({ error: "Cycle not found." }, { status: 404 });
  return Response.json(form);
}

export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const g = await gate(request, params.cycleId);
  if ("response" in g) return g.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const result = await acceptAfterCycle(
    {
      cycleId: params.cycleId,
      email: text(body.email),
      firstName: text(body.firstName),
      lastName: text(body.lastName),
      domainId: text(body.domainId),
      challengeFormId: text(body.challengeFormId) || null,
      startTermId: text(body.startTermId) || null,
      answers: record(body.answers),
      challengeAnswers: record(body.challengeAnswers),
      note: text(body.note),
    },
    g.userId,
    request,
  );
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result, { status: 201 });
}
