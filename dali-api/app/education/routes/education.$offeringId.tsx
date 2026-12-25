import { LISTS } from "~/lib/page-trails";
import { redirect, useLoaderData } from "react-router";
import { redirectToLogin } from "~/lib/login-next";
import type { Route } from "./+types/education.$offeringId";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { withdrawOfferingAction } from "~/education/lib/offering-surface.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { getOfferingDetail } from "~/education/lib/offerings.server";
import { offeringPageData } from "~/education/lib/offering-page.server";
import { OfferingSignUpPage } from "~/education/components/OfferingSignUpPage";
import { prisma } from "~/lib/db.server";
import { recordRouteVisit } from "~/lib/user-pages.server";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.offering.title ?? "Offering"} · DALI OS` },
];

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.offerings,
    { label: (data as { offering?: { title?: string } }).offering?.title ?? "Offering" },
  ],
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const offering = await getOfferingDetail(params.offeringId!);
  if (!offering) throw new Response("Not found", { status: 404 });

  const isManager = await isOfferingManager(auth.user.sub, offering.id);
  if (!isManager && !(await isLabMemberSession(auth, request))) {
    return redirect(`/portal/education/${offering.id}`);
  }

  const myApplication = await prisma.educationApplication.findUnique({
    where: {
      applicantUserId_offeringId: { applicantUserId: auth.user.sub, offeringId: offering.id },
    },
    select: { id: true, status: true, waitlistRank: true },
  });

  if (offering.status === "Draft" && !isManager && !myApplication) {
    throw new Response("Not found", { status: 404 });
  }

  recordRouteVisit(auth.user.sub, `/education/${offering.id}`, offering.title, request);
  return offeringPageData(
    offering,
    myApplication?.status ?? null,
    isManager,
    myApplication?.waitlistRank ?? null,
  );
}

export const action = withdrawOfferingAction;

export default function OfferingDetail() {
  return <OfferingSignUpPage {...useLoaderData<typeof loader>()} base="/education" />;
}
