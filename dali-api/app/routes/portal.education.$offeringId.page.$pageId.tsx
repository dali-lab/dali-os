import { portalCourseTrail } from "~/lib/page-trails";
import { useLoaderData } from "react-router";
import type { Route } from "./+types/portal.education.$offeringId.page.$pageId";
import { OfferingPageView } from "~/education/components/OfferingPageView";
import { loadMaterialPage } from "~/education/lib/offering-surface.server";
import { PORTAL_SURFACE, surfaceTitle } from "~/education/lib/offering-surface";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as { offeringId: string; offeringTitle: string; page?: { title: string } };
    return portalCourseTrail(
      { id: d.offeringId, title: d.offeringTitle },
      { label: "Sessions", to: `/portal/education/${d.offeringId}/hub?tab=sessions` },
      { label: d.page?.title ?? "Page" },
    );
  },
};

export const meta: Route.MetaFunction = ({ data }) => [
  { title: surfaceTitle(PORTAL_SURFACE, data?.page.title ?? "Page") },
];

export const loader = (args: Route.LoaderArgs) => loadMaterialPage(args, PORTAL_SURFACE);

export default function PortalMaterialPage() {
  return <OfferingPageView surface={PORTAL_SURFACE} {...useLoaderData<typeof loader>()} />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
