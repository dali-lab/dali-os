import { redirect } from "react-router";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";

export type AlumniGate =
  | { ok: true; userId: string; userName: string; isAdmin: boolean }
  | { ok: false; kind: "login" | "forbidden" };

export async function gateAlumniOutreach(request: Request): Promise<AlumniGate> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, kind: "login" };
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore || !(await isFeatureEnabled("alumni-outreach", auth.user.sub, roles, request))) {
    return { ok: false, kind: "forbidden" };
  }
  return {
    ok: true,
    userId: auth.user.sub,
    userName: [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || auth.user.email,
    isAdmin: roles.isAdmin,
  };
}

export function gateResponse(request: Request, gate: Extract<AlumniGate, { ok: false }>): Response {
  if (gate.kind === "login") return redirectToLogin(request);
  return redirect("/");
}
