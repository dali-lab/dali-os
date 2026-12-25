import { portalCourseTrail } from "~/lib/page-trails";
import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/portal.education.$offeringId";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { withdrawOfferingAction } from "~/education/lib/offering-surface.server";
import { getOfferingDetail } from "~/education/lib/offerings.server";
import { getMyApplication } from "~/education/lib/apply.server";
import { offeringPageData } from "~/education/lib/offering-page.server";
import { OfferingSignUpPage } from "~/education/components/OfferingSignUpPage";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";

export const handle = {
  breadcrumbTrail: (data: unknown) => portalCourseTrail((data as { offering?: { id: string; title: string } }).offering),
};

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.offering.title ?? "Offering"} · DALI OS` },
];

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (await isLabMemberSession(auth, request)) return redirect(`/education/${params.offeringId}`);

  const offering = await getOfferingDetail(params.offeringId!);
  if (!offering) throw new Response("Not found", { status: 404 });
  const myApplication = await getMyApplication(auth.user.sub, offering.id);
  if (offering.status === "Draft" && !myApplication) {
    throw new Response("Not found", { status: 404 });
  }
  return offeringPageData(
    offering,
    myApplication?.status ?? null,
    false,
    myApplication?.waitlistRank ?? null,
  );
}

export const action = withdrawOfferingAction;

export default function PortalOfferingDetail() {
  return (
    <div className="w-full px-4 py-8 sm:px-6">
      <OfferingSignUpPage {...useLoaderData<typeof loader>()} base="/portal/education" />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
