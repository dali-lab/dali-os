// POST /admin/impersonate
// Starts a BetterAuth impersonation session for the acting Admin (AdminMembership).

import { redirect } from "react-router";
import { resolveBetterAuthAuth } from "~/lib/betterauth-compat.server";
import { isAdmin } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { auth } from "~/lib/betterauth.server";
import { logAuditEvent } from "~/lib/audit";
import { IMPERSONATE_ERROR_PARAM, type ImpersonateError } from "~/admin/lib/impersonate-error";

const PLUGIN_ADMIN_ROLE = "admin";

// A native form post renders whatever comes back as the whole page, and the
// desktop app has no back button, so failures return to the list with a toast.
function backToSiteUsers(request: Request, error: ImpersonateError): Response {
  const origin = new URL(request.url).origin;
  let back = new URL("/admin/site-users", origin);
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      const ref = new URL(referer);
      if (ref.origin === origin && ref.pathname === "/admin/site-users") back = ref;
    } catch {
      // Malformed Referer: fall back to the plain list.
    }
  }
  back.searchParams.set(IMPERSONATE_ERROR_PARAM, error);
  return redirect(back.pathname + back.search);
}

const inFlight = new Map<string, Promise<unknown>>();

// Overlapping requests from one admin would put the role back while the other is still using it.
function oneAtATime<T>(key: string, run: () => Promise<T>): Promise<T> {
  const result = (inFlight.get(key) ?? Promise.resolve()).then(run);
  const settled = result.then(
    () => undefined,
    () => undefined,
  );
  inFlight.set(key, settled);
  void settled.then(() => {
    if (inFlight.get(key) === settled) inFlight.delete(key);
  });
  return result;
}

// The admin plugin authorizes on User.role, which the app never grants, so the actor holds it only for this call.
async function impersonateWithPluginRole(actorId: string, userId: string, request: Request): Promise<Headers> {
  const actorRow = await prisma.user.findUnique({ where: { id: actorId }, select: { role: true } });
  const previousRole = actorRow?.role ?? null;
  const restoreRole = previousRole?.includes(PLUGIN_ADMIN_ROLE) ? "user" : previousRole;
  try {
    await prisma.user.update({ where: { id: actorId }, data: { role: PLUGIN_ADMIN_ROLE } });
    const result = await auth.api.impersonateUser({ body: { userId }, headers: request.headers, returnHeaders: true });
    return result.headers;
  } finally {
    await prisma.user
      .update({ where: { id: actorId }, data: { role: restoreRole } })
      .catch((err) => console.error("[impersonate] couldn't put back the admin's role", err));
  }
}

export async function action({ request }: { request: Request }): Promise<Response> {
  const session = await resolveBetterAuthAuth(request);
  if (!session) return redirect("/login");
  if (session.impersonatedBy) return redirect("/");
  const actor = session.user;

  const adminOk = await isAdmin(actor.sub);
  if (!adminOk) return redirect("/");

  const formData = await request.formData();
  const userId = String(formData.get("userId") ?? "").trim();
  if (!userId) return backToSiteUsers(request, "missing");

  if (userId === actor.sub) return backToSiteUsers(request, "self");

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!target) return backToSiteUsers(request, "missing");

  let baHeaders: Headers;
  try {
    baHeaders = await oneAtATime(actor.sub, () => impersonateWithPluginRole(actor.sub, userId, request));
  } catch {
    return backToSiteUsers(request, "failed");
  }

  await logAuditEvent({
    action: "admin.impersonate.start",
    userId: actor.sub,
    targetId: userId,
    metadata: { targetUserId: userId },
    request,
  });

  const responseHeaders = new Headers();
  baHeaders.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") {
      responseHeaders.append("Set-Cookie", value);
    }
  });
  return redirect("/", { headers: responseHeaders });
}
