import { resolveTermFilter, termWindows } from "~/lib/terms";
import { UPCOMING } from "~/lib/terms.shared";
import { listCatalog, registrationOpen } from "~/education/lib/offerings.server";
import type { BrowseOffering } from "~/education/components/OfferingsBrowser";

const SIGNED_UP = new Set(["Submitted", "Approved", "Waitlisted"]);

export async function browseOfferings(
  request: Request,
  viewer: { userId: string; isCore: boolean; onlyManaged?: boolean },
) {
  const [filter, windows, catalog] = await Promise.all([
    resolveTermFilter(request, { default: "upcoming" }),
    termWindows(),
    listCatalog(viewer.userId, { includeArchived: true }),
  ]);
  const selected = filter.termIds ? windows.filter((w) => filter.termIds!.includes(w.id)) : null;
  const upcomingFrom =
    filter.isUpcoming && selected?.length
      ? new Date(Math.min(...selected.map((w) => w.startDate.getTime())))
      : null;
  const selectedCodes = new Set(selected?.map((w) => w.code));
  const inTerm = (o: { startsAt: Date | null; termCode: string | null }) => {
    if (selected === null) return true;
    if (o.termCode && selectedCodes.has(o.termCode)) return true;
    return upcomingFrom !== null && (o.startsAt === null || o.startsAt >= upcomingFrom);
  };

  const now = new Date();
  const offerings: BrowseOffering[] = catalog
    .filter(inTerm)
    .map((o) => ({
      id: o.id,
      title: o.title,
      type: o.type,
      coverSrc: o.coverSrc,
      iconEmoji: o.iconEmoji,
      termCode: o.termCode,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      sessionCount: o.sessionCount,
      locations: o.locations,
      signUpsOpen: registrationOpen(o, now),
      signedUp: o.myStatus != null && SIGNED_UP.has(o.myStatus),
      myStatus: o.myStatus,
      opensAt: o.status === "Published" && o.registrationOpensAt > now ? o.registrationOpensAt : null,
      canManage: viewer.isCore || o.instructors.some((i) => i.userId === viewer.userId),
    }))
    .filter((o) => !viewer.onlyManaged || o.canManage)
    .sort(
      (a, b) =>
        Number(b.signUpsOpen) - Number(a.signUpsOpen) ||
        (a.startsAt ? new Date(a.startsAt).getTime() : Infinity) -
          (b.startsAt ? new Date(b.startsAt).getTime() : Infinity),
    );

  return { offerings, terms: filter.terms, selectedTerm: filter.selected, defaultTerm: UPCOMING };
}
