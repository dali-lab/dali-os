import { Outlet, useLoaderData, Link, useMatches, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/applicant-layout";
import { requireAuth, redirectPartnerToPortal, impersonationAllowsWrites, isImpersonating } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { getUserRoles } from "~/lib/roles";
import { isValidTimezone, resolveUserTimeZone } from "~/lib/timezone";
import { readDismissedTimeZone } from "~/lib/tz-prompt";
import { TimeZonePrompt } from "~/components/TimeZonePrompt";
import { resolveFeatureFlags } from "~/lib/feature-flags.server";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { ApplicantErrorBoundary, applicantErrorCopy } from "~/components/ApplicantErrorBoundary";
import { LayoutPortalOS } from "~/components/LayoutPortalOS";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const partnerRedirect = await redirectPartnerToPortal(auth);
  if (partnerRedirect) return partnerRedirect;

  const me = await prisma.user.findUnique({
    where: { id: auth.user.sub },
    select: { photoUrl: true, timeZone: true },
  });
  const roles = await getUserRoles(auth.user.sub, request);
  const [avatarUrl, flags] = await Promise.all([
    resolvePhotoUrl(me?.photoUrl),
    resolveFeatureFlags(auth.user.sub, roles),
  ]);

  return {
    user: auth.user,
    avatarUrl,
    flags,
    userTimeZone: resolveUserTimeZone(me),
    userTimeZoneIsExplicit: isValidTimezone(me?.timeZone),
    tzDismissedZone: readDismissedTimeZone(request),
    impersonating: isImpersonating(auth),
    impersonationWrites: impersonationAllowsWrites(),
  };
}

export default function ApplicantLayout() {
  const {
    user,
    avatarUrl,
    flags,
    impersonating,
    impersonationWrites,
    userTimeZone,
    userTimeZoneIsExplicit,
    tzDismissedZone,
  } = useLoaderData<typeof loader>();

  const matches = useMatches();
  const fitViewport = matches.some(
    (m) => (m as { handle?: { fitViewport?: boolean } }).handle?.fitViewport,
  );

  return (
    <LayoutPortalOS user={user} photoUrl={avatarUrl} fitViewport={fitViewport} impersonating={impersonating} impersonationAllowsWrites={impersonationWrites}>
      <FeatureFlagsProvider flags={flags}>
        <Outlet />
      </FeatureFlagsProvider>
      <TimeZonePrompt
        userTimeZone={userTimeZone}
        userTimeZoneIsExplicit={userTimeZoneIsExplicit}
        dismissedZone={tzDismissedZone}
      />
    </LayoutPortalOS>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const shell = useRouteLoaderData<typeof loader>("routes/applicant-layout");
  if (shell && !(shell instanceof Response)) {
    return (
      <LayoutPortalOS
        user={shell.user}
        photoUrl={shell.avatarUrl}
        impersonating={shell.impersonating}
        impersonationAllowsWrites={shell.impersonationWrites}
        fallbackTitle={applicantErrorCopy(error).heading}
      >
        <ApplicantErrorBoundary error={error} />
      </LayoutPortalOS>
    );
  }
  return (
    <div className="os-shell min-h-screen bg-background text-foreground">
      <nav className="os-nav-edge-b flex h-16 items-center bg-os-nav px-4 sm:px-6">
        <Link to="/portal" className="font-os-logo text-2xl font-semibold text-os-accent-ink">
          dali.os
        </Link>
      </nav>
      <ApplicantErrorBoundary error={error} secondaryAction={{ kind: "reload" }} />
    </div>
  );
}
