import { createHash } from "node:crypto";
import { getFrontendUrl } from "~/lib/app-env";
import { prisma } from "~/lib/db.server";
import { APPLICATION_TZ } from "~/lib/timezone";
import { uploadedCoverDataUri } from "~/education/lib/offering-cover.server";
import { offeringPreviewMarkup } from "~/education/lib/offering-preview-markup.server";
import { scheduleSummary, sessionDay } from "~/education/lib/offering-schedule";
import { LINK_PREVIEW_SIZE, type LinkPreviewTags } from "~/lib/preview-image/link-preview-tags";
import { getPreviewImage } from "~/lib/preview-image/preview-image.server";

const OFFERING_PATH = /^\/(?:portal\/)?education\/([\w-]+)(?:\/apply)?\/?(?:[?#]|$)/;

/** What anyone may see of an offering. Only published ones with a schedule, the same ones dali.website lists. */
async function loadPublicOffering(id: string, now = new Date()) {
  const offering = await prisma.educationOffering.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      type: true,
      status: true,
      coverUrl: true,
      requiresReview: true,
      startsAt: true,
      endsAt: true,
      registrationOpensAt: true,
      registrationClosesAt: true,
      sessions: { orderBy: { sequence: "asc" }, select: { datetime: true, location: true } },
    },
  });
  if (!offering || offering.status !== "Published" || !offering.startsAt || !offering.endsAt) return null;
  const { registrationOpensAt: opens, registrationClosesAt: closes, sessions } = offering;
  const signUpsOpen = opens <= now && now <= closes;
  const signUp = signUpsOpen
    ? `${offering.requiresReview ? "Apply" : "Sign up"} by ${sessionDay(closes, APPLICATION_TZ)}`
    : opens > now
      ? `Opens ${sessionDay(opens, APPLICATION_TZ)}`
      : "Sign-ups closed";
  const schedule = scheduleSummary(sessions.map((s) => ({ datetime: s.datetime, endsAt: null })), APPLICATION_TZ);
  const when = [schedule.range, schedule.pattern].filter(Boolean).join(" · ");
  const location = sessions.find((s) => s.location)?.location;
  const card = {
    id: offering.id,
    title: offering.title,
    type: offering.type,
    coverUrl: offering.coverUrl,
    when,
    signUp,
    signUpsOpen,
    pills: [`${sessions.length} session${sessions.length === 1 ? "" : "s"}`, ...(location ? [location] : [])],
  };
  return {
    card,
    description: [offering.type, when, signUp].join(" · "),
    version: createHash("sha256").update(JSON.stringify(card)).digest("hex").slice(0, 16),
  };
}

/** Preview tags for the page a signed-out visitor was sent here from, when it is a public offering. */
export async function offeringPreviewFor(next: string | null): Promise<LinkPreviewTags | null> {
  const id = next && OFFERING_PATH.exec(next)?.[1];
  const offering = id ? await loadPublicOffering(id) : null;
  if (!offering) return null;
  return {
    title: offering.card.title,
    description: offering.description,
    image: {
      url: `${getFrontendUrl()}/education/${offering.card.id}/preview.png?v=${offering.version}`,
      alt: `${offering.card.title}, ${offering.description}`,
    },
  };
}

/** Undefined when the offering isn't public, null when the picture can't be drawn. */
export async function renderOfferingPreview(id: string): Promise<Buffer | null | undefined> {
  const offering = await loadPublicOffering(id);
  if (!offering) return undefined;
  return getPreviewImage({
    kind: "offering",
    id: offering.card.id,
    version: offering.version,
    size: LINK_PREVIEW_SIZE,
    markup: async () => offeringPreviewMarkup(offering.card, await uploadedCoverDataUri(offering.card.coverUrl)),
  });
}
