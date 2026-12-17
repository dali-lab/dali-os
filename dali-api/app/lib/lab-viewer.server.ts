import { redirect } from "react-router";
import { requireAuth, redirectPartnerToPortal } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles, type UserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import type { FeatureFlagKey } from "~/lib/feature-flags";

export type LabViewerOptions = {
  flag?: FeatureFlagKey;
  allow?: (roles: UserRoles) => boolean;
  denied?: "404" | "home";
  allowImpersonatedWrite?: boolean;
};

export async function requireLabViewer(request: Request, opts: LabViewerOptions = {}) {
  const auth = await requireAuth(request, { allowImpersonatedWrite: opts.allowImpersonatedWrite });
  if (!auth.ok) throw redirectToLogin(request);
  const userId = auth.user.sub;
  const rolesRead = getUserRoles(userId, request);
  rolesRead.catch(() => {});
  const partnerRedirect = await redirectPartnerToPortal(auth);
  if (partnerRedirect) throw partnerRedirect;
  const roles = await rolesRead;
  if (!roles.isLabMember) throw redirect("/portal");
  if (opts.allow && !opts.allow(roles)) {
    throw opts.denied === "home" ? redirect("/") : new Response("Not found", { status: 404 });
  }
  if (opts.flag && !(await isFeatureEnabled(opts.flag, userId, roles, request))) {
    throw new Response("Not found", { status: 404 });
  }
  return { auth, user: auth.user, userId, roles };
}

export const labMemberOrCore = (roles: UserRoles) => roles.isLabMember || roles.isCore;
