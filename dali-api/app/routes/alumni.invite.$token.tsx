import { redirect, useActionData, useLoaderData, useNavigation } from "react-router";
import type { Route } from "./+types/alumni.invite.$token";
import { requireAuth } from "~/lib/auth";
import { linkPreviewTags } from "~/lib/preview-image/link-preview-tags";
import { logAuditEvent } from "~/lib/audit";
import { getClientIp } from "~/lib/rate-limit";
import { clearSessionCookie } from "~/lib/cookies";
import { mintBetterAuthSession } from "~/lib/betterauth-session.server";
import { appendBetterAuthSessionCookie } from "~/lib/betterauth-cookie.server";
import { loadInviteHistory, lookupAlumniInvite, redeemAlumniInvite, sendFreshAlumniInvite } from "~/alumni/lib/alumni-invite.server";
import { alumniLandingFor } from "~/alumni/lib/alumni-onboarding.server";
import { adoptInviteAddress } from "~/members/lib/contact-email.server";
import { InviteLanding } from "~/components/alumni-onboarding/InviteLanding";

export const meta: Route.MetaFunction = () =>
  linkPreviewTags({
    title: "Welcome back to DALI",
    pageTitle: "DALI OS · Welcome back",
    description: "Open your invitation to join DALI OS as an alum.",
    noindex: true,
  });

export async function loader({ request, params }: Route.LoaderArgs) {
  const invite = await lookupAlumniInvite(params.token);
  const auth = await requireAuth(request);
  if (auth.ok && invite.userId === auth.user.sub) {
    return redirect(await alumniLandingFor(auth.user.sub, "/", request));
  }
  if (invite.status !== "valid" || !invite.userId) return { status: "unavailable" as const };
  const signedInAs = auth.ok
    ? [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || "another account"
    : null;
  return {
    status: "valid" as const,
    firstName: invite.firstName ?? "",
    history: await loadInviteHistory(invite.userId),
    signedInAs,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();

  if (form.get("intent") === "new-link") {
    await sendFreshAlumniInvite(params.token);
    return { requested: true as const };
  }

  const redeemed = await redeemAlumniInvite(params.token);
  if (!redeemed.ok) return { expired: true as const };

  const headers = new Headers();
  const session = await mintBetterAuthSession({
    userId: redeemed.userId,
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("User-Agent") ?? undefined,
  });
  await appendBetterAuthSessionCookie(headers, session.token);
  clearSessionCookie(headers);

  await adoptInviteAddress(redeemed.userId, redeemed.sentTo, request);
  await logAuditEvent({
    action: "login.success",
    userId: redeemed.userId,
    metadata: { via: "alumni-invite", method: "alumni-invite" },
    request,
  });
  const landing = await alumniLandingFor(redeemed.userId, "/", request);
  return redirect(landing, { headers });
}

export default function AlumniInvite() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const expired = Boolean(actionData && "expired" in actionData);
  return (
    <InviteLanding
      data={expired ? { status: "unavailable" } : data}
      requested={Boolean(actionData && "requested" in actionData)}
      submitting={navigation.state === "submitting"}
    />
  );
}
