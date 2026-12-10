import { impersonationAllowsWrites, isImpersonating } from "~/lib/auth";
import { guardFeatureOutsideAlumniView } from "~/lib/feature-guard.server";
import { isHttpError } from "~/lib/http-error";
import { loadExpenseViewer } from "../lib/viewer.server";
import { expenseAccessDenial, type ExpenseViewer } from "../lib/access";

export type Guarded = { ok: true; viewer: ExpenseViewer } | { ok: false; response: Response };

export function failure(e: unknown): Response {
  if (!isHttpError(e)) throw e;
  return Response.json({ ok: false, error: e.message }, { status: e.status });
}

export async function guardExpenses(
  request: Request,
  opts: { write: boolean; page: boolean },
): Promise<Guarded> {
  const guard = await guardFeatureOutsideAlumniView(request, {
    flag: "expenses",
    page: opts.page,
    json: (error) => ({ ok: false, error }),
    unauthorizedMessage: "Sign in again to continue.",
    blockedMessage: "Expenses can't be changed while viewing as someone else.",
    denial: ({ auth, roles, isLabMember }) => {
      const denial = expenseAccessDenial({
        isLabMember,
        hasAlumniView: roles.hasAlumniView,
        readOnlyImpersonation: opts.write && isImpersonating(auth) && !impersonationAllowsWrites(),
      });
      return denial === "impersonated_write" ? "blocked" : denial;
    },
  });
  if (!guard.ok) return guard;
  return { ok: true, viewer: await loadExpenseViewer(guard.userId, request) };
}
