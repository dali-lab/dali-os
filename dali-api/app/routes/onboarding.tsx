// Onboarding IS the profile form bound in Hiring → Onboarding, rendered INLINE here —
// no cross-URL redirect.
// Submitting the form writes the member's profile, stamps DALIMember.onboardedAt,
// and clears the onboarding task (see submitMemberForm in public-form.ts).
// Everything else happens in earlier provisioning (DALI email, Slack invite) or
// the later party tour (calendar, app install, MCP). Already-onboarded members
// or non-members are sent home so the form never shows to established members.

import type { Route } from "./+types/onboarding";
import { Link, redirect, useLoaderData } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { requireAuth } from "~/lib/auth";
import { useOsShellRoot } from "~/lib/os-shell";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { loadPublicForm } from "~/forms/lib/public-form";
import {
  MemberFormFillView,
  MemberFormShell,
} from "~/forms/components/MemberFormFillView";
import { getOnboardingFormBinding } from "~/members/lib/onboarding-form.server";
import { needsMemberOnboarding } from "~/members/lib/member-onboarding";

export const meta: Route.MetaFunction = () => [{ title: "Welcome · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const member = await prisma.dALIMember.findUnique({
    where: { userId: auth.user.sub },
    select: {
      onboardedAt: true,
      user: { select: { membershipStatus: true, adminMembership: { select: { isStaff: true } } } },
    },
  });
  if (!member) return redirect("/portal");
  const pending = needsMemberOnboarding({
    onboardedAt: member.onboardedAt,
    membershipStatus: member.user.membershipStatus,
    isStaff: member.user.adminMembership?.isStaff === true,
  });
  if (!pending) return redirect("/");

  // Resolve the onboarding form's token, then load it the same way the fill
  // route does so we render an identical form inline (no redirect).
  const binding = await getOnboardingFormBinding();
  const profileForm = binding?.published ? binding : null;
  const form = profileForm?.publicToken
    ? await loadPublicForm(profileForm.publicToken, auth.user.sub)
    : null;

  return {
    userId: auth.user.sub,
    form: form ? { ...form, token: profileForm!.publicToken! } : null,
  };
}

export default function OnboardingPage() {
  useOsShellRoot(true);
  const { form, userId } = useLoaderData<typeof loader>();
  return (
    <div className="os-shell min-h-screen bg-background text-foreground">
      <MemberFormShell>
        {form ? (
          <MemberFormFillView data={form} saveProgress progressUserId={userId} />
        ) : (
          <div className="py-10 text-center">
            <h1 className="font-heading text-xl font-bold text-foreground">
              Your onboarding form isn't ready
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              The form hasn't been published yet. You can use DALI OS now and fill it in once it's ready.
            </p>
            <Link to="/" className={buttonClasses("primary", "md", "mt-6")}>
              Continue to DALI OS
            </Link>
          </div>
        )}
      </MemberFormShell>
    </div>
  );
}
