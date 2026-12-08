import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/education.offerings";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { resolveTermFilter, termWindows } from "~/lib/terms";
import { listCatalog, registrationOpen } from "~/education/lib/offerings.server";
import { OfferingsBrowser, type BrowseOffering } from "~/education/components/OfferingsBrowser";

export const meta: Route.MetaFunction = () => [{ title: "Offerings · DALI OS" }];

export const handle = {
  hideBreadcrumbs: true,
};

const SIGNED_UP = new Set(["Submitted", "Approved", "Waitlisted"]);

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isLabMemberOrAlum && !roles.isCore && !roles.isInstructor) {
    return redirect("/portal/education");
  }

  const [filter, windows, catalog] = await Promise.all([
    resolveTermFilter(request),
    termWindows(),
    listCatalog(auth.user.sub, { includeArchived: true }),
  ]);
  const defaultTerm = filter.terms.find((t) => t.isCurrent)?.id ?? filter.terms[0]?.id ?? "";
  const selectedWindows = filter.termIds
    ? windows.filter((w) => filter.termIds!.includes(w.id))
    : null;
  const inTerm = (startsAt: Date | null) =>
    selectedWindows === null ||
    (startsAt !== null &&
      selectedWindows.some((w) => w.startDate <= startsAt && startsAt <= w.endDate));

  const now = new Date();
  const offerings: BrowseOffering[] = catalog
    .filter((o) => inTerm(o.startsAt))
    .map((o) => ({
      id: o.id,
      title: o.title,
      type: o.type,
      coverSrc: o.coverSrc,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      sessionCount: o.sessionCount,
      locations: o.locations,
      signUpsOpen: registrationOpen(o, now),
      signedUp: o.myStatus != null && SIGNED_UP.has(o.myStatus),
      canManage: roles.isCore || o.instructors.some((i) => i.userId === auth.user.sub),
    }))
    .filter((o) => roles.isLabMemberOrAlum || o.canManage)
    .sort(
      (a, b) =>
        Number(b.signUpsOpen) - Number(a.signUpsOpen) ||
        (a.startsAt ? new Date(a.startsAt).getTime() : Infinity) -
          (b.startsAt ? new Date(b.startsAt).getTime() : Infinity),
    );

  return {
    offerings,
    terms: filter.terms,
    selectedTerm: filter.selected,
    defaultTerm,
  };
}

export default function EducationOfferings() {
  const { offerings, terms, selectedTerm, defaultTerm } = useLoaderData<typeof loader>();
  return (
    <OfferingsBrowser
      offerings={offerings}
      terms={terms}
      selectedTerm={selectedTerm}
      defaultTerm={defaultTerm}
    />
  );
}
