import { redirect, useLoaderData, Link } from "react-router";
import type { Route } from "./+types/education.offerings";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { listCatalog } from "~/education/lib/offerings.server";
import {
  OfferingCatalog,
  type CatalogOffering,
} from "~/education/components/OfferingCatalog";
import { buttonClasses } from "~/components/ui/Button";

export const meta: Route.MetaFunction = () => [{ title: "Offerings · DALI OS" }];

export const handle = {
  // Offering pages name themselves in their own headers, so the trail above
  // them only repeated where you already are.
  hideBreadcrumbs: true,
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const roles = await getUserRoles(auth.user.sub, request);
  // Every lab member browses here. An external instructor (no DALIMember row)
  // reaches it too, for the offerings they teach — the layout keeps them in the
  // instructor chrome. Anyone else belongs on the portal mirror.
  const canManage = roles.isCore || roles.isInstructor;
  if (!roles.isLabMemberOrAlum && !canManage) return redirect("/portal/education");

  // Browse is the learner's lens: the published catalog only. Drafts, archived
  // offerings and everything operational live on /education/teaching.
  const catalog = roles.isLabMemberOrAlum ? await listCatalog(auth.user.sub) : [];
  return {
    offerings: catalog as CatalogOffering[],
    canTeach: canManage,
  };
}

export default function EducationOfferings() {
  const { offerings, canTeach } = useLoaderData<typeof loader>();

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground">
            Offerings
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Workshops, miniseries, and fellowships run by the lab. Open one to
            apply or RSVP.
          </p>
        </div>
        {canTeach && (
          <Link to="/education/teaching" className={buttonClasses("secondary", "sm")}>
            Teaching
          </Link>
        )}
      </header>

      <OfferingCatalog offerings={offerings} to={(id) => `/education/${id}`} />
    </div>
  );
}
