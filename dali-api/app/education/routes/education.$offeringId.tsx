import { redirect, useLoaderData } from "react-router";
import { redirectToLogin } from "~/lib/login-next";
import type { Route } from "./+types/education.$offeringId";
import { requireAuth } from "~/lib/auth";
import { withdrawOfferingAction } from "~/education/lib/offering-surface.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { getOfferingDetail } from "~/education/lib/offerings.server";
import { offeringPageData } from "~/education/lib/offering-page.server";
import { OfferingSignUpPage } from "~/education/components/OfferingSignUpPage";
import { prisma } from "~/lib/db.server";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { isLabMemberOrAlum } from "~/lib/roles";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.offering.title ?? "Offering"} · DALI OS` },
];

export const handle = {
  hideBreadcrumbs: true,
  breadcrumb: (data: { offering: { title: string } } | undefined) =>
    data?.offering.title ?? "Offering",
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const offering = await getOfferingDetail(params.offeringId!);
  if (!offering) throw new Response("Not found", { status: 404 });

  const isManager = await isOfferingManager(auth.user.sub, offering.id);
  if (auth.user.type === "dartmouth" && !isManager) {
    return redirect(`/portal/education/${offering.id}`);
  }

  const myApplication = await prisma.educationApplication.findUnique({
    where: {
      applicantUserId_offeringId: { applicantUserId: auth.user.sub, offeringId: offering.id },
    },
    select: { id: true, status: true },
  });

  if (offering.status === "Draft" && !isManager && !myApplication) {
    throw new Response("Not found", { status: 404 });
  }

  recordRouteVisit(auth.user.sub, `/education/${offering.id}`, offering.title, request);
  const canViewMaterials =
    !isManager &&
    myApplication?.status !== "Approved" &&
    offering.status !== "Draft" &&
    auth.user.type === "member" &&
    (await isLabMemberOrAlum(auth.user.sub, request));
  return offeringPageData(offering, myApplication?.status ?? null, isManager, canViewMaterials);
}

export const action = withdrawOfferingAction;

export default function OfferingDetail() {
  return <OfferingSignUpPage {...useLoaderData<typeof loader>()} base="/education" />;
}
