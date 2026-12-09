import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/education.offerings";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { browseOfferings } from "~/education/lib/offerings-browse.server";
import { OfferingsBrowser } from "~/education/components/OfferingsBrowser";

export const meta: Route.MetaFunction = () => [{ title: "Offerings · DALI OS" }];

export const handle = {
  hideBreadcrumbs: true,
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isLabMemberOrAlum && !roles.isCore && !roles.isInstructor) {
    return redirect("/portal/education");
  }
  return browseOfferings(request, {
    userId: auth.user.sub,
    isCore: roles.isCore,
    onlyManaged: !roles.isLabMemberOrAlum,
  });
}

export default function EducationOfferings() {
  return <OfferingsBrowser {...useLoaderData<typeof loader>()} base="/education" />;
}
