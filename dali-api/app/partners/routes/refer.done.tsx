// Confirmation page after a member submits a referral.

import { PageTitle } from "~/components/PageTitle";
import { buttonClasses } from "~/components/ui/Button";
import { Link } from "react-router";
import { Check } from "lucide-react";
import type { Route } from "./+types/refer.done";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";

export const handle = {
  breadcrumbTrail: [{ label: "Refer a partner", to: "/refer" }, { label: "Referral submitted" }],
};

export const meta: Route.MetaFunction = () => [
  { title: "Referral submitted · DALI OS" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const redirectResp = await redirectToPortalUnlessLabMember(auth, request);
  if (redirectResp) return redirectResp;
  return {};
}

export default function ReferDone() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-foreground">
        <Check className="size-icon-xl" />
      </div>
      <PageTitle>Referral in</PageTitle>
      <p className="max-w-md text-sm text-muted-foreground">
        Partner Relations has been notified. They'll take it from here and ping
        you if they need more context. If and when the partner signs on with
        DALI, the bounty is yours.
      </p>
      <div className="flex items-center gap-3">
        <Link
          to="/refer"
          className={buttonClasses("primary")}
        >
          Refer another partner
        </Link>
        <Link
          to="/"
          className={buttonClasses("secondary")}
        >
          Back to home
        </Link>
      </div>
    </div>
  );
}
