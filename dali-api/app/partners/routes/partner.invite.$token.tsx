import { Form, redirect, useLoaderData, useNavigation } from "react-router";
import type { Route } from "./+types/partner.invite.$token";
import { prisma } from "~/lib/db.server";
import { startLoginSession } from "~/lib/login-session.server";
import { logAuditEvent } from "~/lib/audit";
import {
  acceptPartnerInvite,
  peekPartnerInvite,
} from "~/partners/lib/invites.server";
import { linkPreviewTags } from "~/lib/preview-image/link-preview-tags";
import { useOsShellRoot } from "~/lib/os-shell";
import { buttonClasses } from "~/components/ui/Button";

export const meta: Route.MetaFunction = () =>
  linkPreviewTags({
    title: "You're invited to DALI OS",
    pageTitle: "DALI OS · Partner invitation",
    description: "Accept the invitation to work with DALI Lab in the partner portal.",
    noindex: true,
  });

// Same GET-landing / POST-consume shape as the magic-link verify route —
// scanners must not be able to burn the invite.
export async function loader({ params }: Route.LoaderArgs) {
  const invite = await peekPartnerInvite(params.token!);
  return { invite };
}

export async function action({ request, params }: Route.ActionArgs) {
  const result = await acceptPartnerInvite(params.token!, request);
  if ("error" in result) return result;

  // Accepting signs the invitee in as the invite's user, replacing any
  // existing session cookie — the invite token itself is the credential.
  await logAuditEvent({
    action: "login.success",
    userId: result.userId,
    metadata: { provider: "invite", authType: "partner" },
    request,
  });

  const user = await prisma.user.findUnique({
    where: { id: result.userId },
    select: { firstName: true },
  });

  const headers = new Headers();
  await startLoginSession(headers, request, result.userId);
  // Fresh accounts still need a name; onboarding handles profile completion
  // for PartnerContact-based accounts without a firstName set.
  return redirect(user?.firstName ? "/partner" : "/partner/onboarding", {
    headers,
  });
}

export default function PartnerInvite({ actionData }: Route.ComponentProps) {
  const { invite } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const error = actionData && "error" in actionData ? actionData.error : null;

  useOsShellRoot(true);

  return (
    <div className="os-shell flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="w-full max-w-sm rounded-os-card bg-card p-8 text-center border border-border">
        <span className="font-os-logo text-2xl font-semibold text-os-accent-ink">
          dali.os
        </span>
        {invite && !error ? (
          <>
            <h1 className="font-heading text-2xl font-bold text-foreground mt-6 mb-2">
              Join {invite.orgName}
            </h1>
            <p className="text-muted-foreground mb-8">
              You've been invited to join <strong>{invite.orgName}</strong> on
              the DALI Lab partner portal as {invite.email}.
            </p>
            <Form method="post">
              <button
                type="submit"
                disabled={submitting}
                className={buttonClasses("primary", "md", "w-full")}
              >
                {submitting ? "Joining…" : "Accept invitation"}
              </button>
            </Form>
          </>
        ) : (
          <>
            <h1 className="font-heading text-2xl font-bold text-foreground mt-6 mb-2">
              Invitation unavailable
            </h1>
            <p className="text-muted-foreground mb-8">
              {error ??
                "This invitation is invalid, expired, or was revoked. Ask your organization to send a new one."}
            </p>
            <a href="/partner/login" className={buttonClasses("primary", "md", "inline-block")}>
              Go to partner sign in
            </a>
          </>
        )}
      </div>
    </div>
  );
}
