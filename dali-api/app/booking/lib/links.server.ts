import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { isUniqueViolation } from "~/lib/prisma-errors";
import { linkUrl, ownerPath } from "~/lib/booking-urls.server";
import { APPLICATION_TZ, pickUserTimezone } from "~/lib/timezone";
import { resolvePhotoUrl } from "~/lib/photo";
import type { BookingLink } from "~/generated/prisma/client";
import { nextFreeSlug, slugify, validateSlug, type SlugError } from "~/booking/lib/slug";
import type {
  BookingErrorCode,
  BookingWindow,
  HostLinkInput,
  HostLinkView,
  PublicLinkView,
} from "~/booking/lib/types";

export const OWNER_SELECT = {
  id: true,
  handle: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  timeZone: true,
  email: true,
  daliEmail: true,
  dartmouthEmail: true,
} as const;

export type LinkOwner = {
  id: string;
  handle: string | null;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  timeZone: string | null;
  email: string | null;
  daliEmail: string | null;
  dartmouthEmail: string | null;
};

export type LinkWithOwner = BookingLink & { owner: LinkOwner };

export type LinkWriteError =
  | { field: "slug"; error: "slug_taken" | SlugError }
  | { field: "title" | "windows" | "durations" | "seats"; error: "invalid" };

export type LinkWriteResult = { ok: true; link: HostLinkView } | { ok: false; failure: LinkWriteError };

export const ownerName = (o: Pick<LinkOwner, "firstName" | "lastName">) => `${o.firstName} ${o.lastName}`.trim();
export const ownerReplyEmail = (o: Pick<LinkOwner, "email" | "daliEmail" | "dartmouthEmail">) =>
  o.daliEmail ?? o.dartmouthEmail ?? o.email ?? "";
export { linkUrl, ownerPath };

export function toPublicLinkView(link: BookingLink, owner: LinkOwner): PublicLinkView {
  return {
    id: link.id,
    slug: link.slug,
    title: link.title,
    description: link.description,
    kind: link.kind,
    durations: link.durations,
    seats: link.seats,
    locationKind: link.locationKind,
    locationText: link.locationText,
    audience: link.audience,
    maxDaysAhead: link.maxDaysAhead,
    artSalt: link.artSalt,
    host: {
      id: owner.id,
      handle: owner.handle,
      name: ownerName(owner),
      photoUrl: owner.photoUrl,
      timezone: pickUserTimezone(owner.timeZone, APPLICATION_TZ),
    },
    bookingPageUrl: linkUrl(owner, link.slug),
  };
}

export function toHostLinkView(
  link: BookingLink,
  owner: Pick<LinkOwner, "id" | "handle">,
  upcoming: { count: number; next: Date | null },
): HostLinkView {
  return {
    id: link.id,
    slug: link.slug,
    previousSlugs: link.previousSlugs,
    title: link.title,
    description: link.description,
    kind: link.kind,
    durations: link.durations,
    seats: link.seats,
    locationKind: link.locationKind,
    locationText: link.locationText,
    roomId: link.roomId,
    useWorkingHours: link.useWorkingHours,
    windows: (link.windows as BookingWindow[]) ?? [],
    minNoticeMin: link.minNoticeMin,
    maxDaysAhead: link.maxDaysAhead,
    bufferMin: link.bufferMin,
    dailyCap: link.dailyCap,
    audience: link.audience,
    listed: link.listed,
    artSalt: link.artSalt,
    pausedAt: link.pausedAt?.toISOString() ?? null,
    upcomingCount: upcoming.count,
    nextBookingAt: upcoming.next?.toISOString() ?? null,
    url: linkUrl(owner, link.slug),
    createdAt: link.createdAt.toISOString(),
  };
}

async function upcomingByLink(linkIds: string[], now: Date) {
  if (linkIds.length === 0) return new Map<string, { count: number; next: Date | null }>();
  const rows = await prisma.booking.groupBy({
    by: ["linkId"],
    where: { linkId: { in: linkIds }, status: "Confirmed", startTime: { gte: now } },
    _count: { _all: true },
    _min: { startTime: true },
  });
  return new Map(rows.map((r) => [r.linkId, { count: r._count._all, next: r._min.startTime }]));
}

async function viewOf(link: BookingLink, owner: Pick<LinkOwner, "id" | "handle">): Promise<HostLinkView> {
  const upcoming = (await upcomingByLink([link.id], new Date())).get(link.id) ?? { count: 0, next: null };
  return toHostLinkView(link, owner, upcoming);
}

async function loadOwner(ownerId: string) {
  return prisma.user.findUniqueOrThrow({ where: { id: ownerId }, select: OWNER_SELECT });
}

export async function listHostLinks(ownerId: string): Promise<HostLinkView[]> {
  const [links, owner] = await Promise.all([
    prisma.bookingLink.findMany({
      where: { ownerId, deletedAt: null },
      orderBy: { createdAt: "asc" },
    }),
    loadOwner(ownerId),
  ]);
  const upcoming = await upcomingByLink(
    links.map((l) => l.id),
    new Date(),
  );
  return links.map((l) => toHostLinkView(l, owner, upcoming.get(l.id) ?? { count: 0, next: null }));
}

export async function getOwnedLink(ownerId: string, linkId: string): Promise<BookingLink | null> {
  const link = await prisma.bookingLink.findUnique({ where: { id: linkId } });
  return link && link.ownerId === ownerId && !link.deletedAt ? link : null;
}

export async function getHostLinkView(ownerId: string, linkId: string): Promise<HostLinkView | null> {
  const link = await getOwnedLink(ownerId, linkId);
  return link ? viewOf(link, await loadOwner(ownerId)) : null;
}

async function takenSlugs(ownerId: string, exceptLinkId?: string): Promise<Set<string>> {
  const rows = await prisma.bookingLink.findMany({
    where: { ownerId, ...(exceptLinkId ? { id: { not: exceptLinkId } } : {}) },
    select: { slug: true, previousSlugs: true },
  });
  return new Set(rows.flatMap((r) => [r.slug, ...r.previousSlugs]));
}

function normalizeFields(input: HostLinkInput, current?: BookingLink) {
  const kind = input.kind ?? current?.kind ?? "OneOnOne";
  const useWorkingHours = input.useWorkingHours ?? current?.useWorkingHours ?? true;
  const windows = input.windows ?? ((current?.windows as BookingWindow[] | undefined) ?? []);
  const seatsRaw = input.seats ?? current?.seats ?? 1;
  const durations = input.durations ?? current?.durations ?? [30];
  return {
    kind,
    useWorkingHours,
    windows,
    seats: kind === "OneOnOne" ? 1 : seatsRaw,
    durations: [...new Set(durations)].sort((a, b) => a - b),
  };
}

function checkCross(fields: ReturnType<typeof normalizeFields>): LinkWriteError | null {
  if (!fields.useWorkingHours && fields.windows.length === 0) return { field: "windows", error: "invalid" };
  if (fields.durations.length === 0) return { field: "durations", error: "invalid" };
  return null;
}

export async function createLink(ownerId: string, input: HostLinkInput): Promise<LinkWriteResult> {
  const fields = normalizeFields(input);
  const cross = checkCross(fields);
  if (cross) return { ok: false, failure: cross };

  const taken = await takenSlugs(ownerId);
  let slug: string;
  if (input.slug) {
    const slugError = validateSlug(input.slug);
    if (slugError) return { ok: false, failure: { field: "slug", error: slugError } };
    if (taken.has(input.slug)) return { ok: false, failure: { field: "slug", error: "slug_taken" } };
    slug = input.slug;
  } else {
    const base = slugify(input.title);
    slug = nextFreeSlug(validateSlug(base) ? "link" : base, taken);
  }

  const owner = await loadOwner(ownerId);
  try {
    const link = await withEvents(async (tx) => {
      const created = await tx.bookingLink.create({
      data: {
        ownerId,
        slug,
        title: input.title,
        description: input.description ?? null,
        kind: fields.kind,
        durations: fields.durations,
        seats: fields.seats,
        locationKind: input.locationKind ?? "Meet",
        locationText: input.locationText ?? null,
        roomId: input.roomId ?? null,
        useWorkingHours: fields.useWorkingHours,
        windows: fields.windows,
        minNoticeMin: input.minNoticeMin ?? 1440,
        maxDaysAhead: input.maxDaysAhead ?? 60,
        bufferMin: input.bufferMin ?? 15,
        dailyCap: input.dailyCap ?? null,
        audience: input.audience ?? "AnyoneWithLink",
        listed: input.listed ?? false,
        artSalt: input.artSalt ?? null,
      },
      });
      await emit(tx, {
        type: "booking_link.created",
        entityId: created.id,
        actor: memberActor(ownerId),
        data: { duplicated: false },
      });
      return created;
    });
    return { ok: true, link: toHostLinkView(link, owner, { count: 0, next: null }) };
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, failure: { field: "slug", error: "slug_taken" } };
    throw err;
  }
}

export async function updateLink(
  ownerId: string,
  linkId: string,
  input: Partial<HostLinkInput>,
): Promise<LinkWriteResult | null> {
  const current = await getOwnedLink(ownerId, linkId);
  if (!current) return null;

  const fields = normalizeFields(input as HostLinkInput, current);
  const cross = checkCross(fields);
  if (cross) return { ok: false, failure: cross };

  let slug = current.slug;
  let previousSlugs = current.previousSlugs;
  if (input.slug && input.slug !== current.slug) {
    const slugError = validateSlug(input.slug);
    if (slugError) return { ok: false, failure: { field: "slug", error: slugError } };
    const taken = await takenSlugs(ownerId, linkId);
    if (taken.has(input.slug)) return { ok: false, failure: { field: "slug", error: "slug_taken" } };
    slug = input.slug;
    previousSlugs = [...new Set([...current.previousSlugs, current.slug])].filter((s) => s !== slug);
  }

  const owner = await loadOwner(ownerId);
  try {
    const link = await withEvents(async (tx) => {
      const updated = await tx.bookingLink.update({
      where: { id: linkId },
      data: {
        slug,
        previousSlugs,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        kind: fields.kind,
        durations: fields.durations,
        seats: fields.seats,
        useWorkingHours: fields.useWorkingHours,
        windows: fields.windows,
        ...(input.locationKind !== undefined ? { locationKind: input.locationKind } : {}),
        ...(input.locationText !== undefined ? { locationText: input.locationText } : {}),
        ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
        ...(input.minNoticeMin !== undefined ? { minNoticeMin: input.minNoticeMin } : {}),
        ...(input.maxDaysAhead !== undefined ? { maxDaysAhead: input.maxDaysAhead } : {}),
        ...(input.bufferMin !== undefined ? { bufferMin: input.bufferMin } : {}),
        ...(input.dailyCap !== undefined ? { dailyCap: input.dailyCap } : {}),
        ...(input.audience !== undefined ? { audience: input.audience } : {}),
        ...(input.listed !== undefined ? { listed: input.listed } : {}),
        ...(input.artSalt !== undefined ? { artSalt: input.artSalt } : {}),
      },
      });
      await emit(tx, {
        type: "booking_link.updated",
        entityId: linkId,
        actor: memberActor(ownerId),
        data: { change: "edited" },
      });
      return updated;
    });
    return { ok: true, link: await viewOf(link, owner) };
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, failure: { field: "slug", error: "slug_taken" } };
    throw err;
  }
}

export async function duplicateLink(ownerId: string, linkId: string): Promise<LinkWriteResult | null> {
  const source = await getOwnedLink(ownerId, linkId);
  if (!source) return null;
  const taken = await takenSlugs(ownerId);
  const owner = await loadOwner(ownerId);
  try {
    const link = await withEvents(async (tx) => {
      const created = await tx.bookingLink.create({
      data: {
        ownerId,
        slug: nextFreeSlug(source.slug, taken),
        title: source.title,
        description: source.description,
        kind: source.kind,
        durations: source.durations,
        seats: source.seats,
        locationKind: source.locationKind,
        locationText: source.locationText,
        roomId: source.roomId,
        useWorkingHours: source.useWorkingHours,
        windows: source.windows ?? [],
        minNoticeMin: source.minNoticeMin,
        maxDaysAhead: source.maxDaysAhead,
        bufferMin: source.bufferMin,
        dailyCap: source.dailyCap,
        audience: source.audience,
        listed: false,
        artSalt: null,
      },
      });
      await emit(tx, {
        type: "booking_link.created",
        entityId: created.id,
        actor: memberActor(ownerId),
        data: { duplicated: true },
      });
      return created;
    });
    return { ok: true, link: toHostLinkView(link, owner, { count: 0, next: null }) };
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, failure: { field: "slug", error: "slug_taken" } };
    throw err;
  }
}

export async function setLinkPaused(ownerId: string, linkId: string, paused: boolean): Promise<HostLinkView | null> {
  const current = await getOwnedLink(ownerId, linkId);
  if (!current) return null;
  const link = await withEvents(async (tx) => {
    const updated = await tx.bookingLink.update({
      where: { id: linkId },
      data: { pausedAt: paused ? (current.pausedAt ?? new Date()) : null },
    });
    await emit(tx, {
      type: "booking_link.updated",
      entityId: linkId,
      actor: memberActor(ownerId),
      data: { change: paused ? "paused" : "resumed" },
    });
    return updated;
  });
  return viewOf(link, await loadOwner(ownerId));
}

export type ResolvedLink =
  | { found: true; link: LinkWithOwner; renamedFrom: string | null }
  | { found: false };

export async function withDisplayPhoto<T extends { photoUrl: string | null }>(owner: T): Promise<T> {
  return { ...owner, photoUrl: await resolvePhotoUrl(owner.photoUrl) };
}

export async function findOwnerByHandle(handle: string): Promise<LinkOwner | null> {
  const owner = await prisma.user.findFirst({
    where: { OR: [{ handle: { equals: handle, mode: "insensitive" } }, { id: handle }] },
    select: OWNER_SELECT,
  });
  return owner && withDisplayPhoto(owner);
}

export async function resolveLink(handle: string, slug: string): Promise<ResolvedLink> {
  const owner = await findOwnerByHandle(handle);
  if (!owner) return { found: false };
  const current = await prisma.bookingLink.findFirst({ where: { ownerId: owner.id, slug, deletedAt: null } });
  if (current) return { found: true, link: { ...current, owner }, renamedFrom: null };
  const renamed = await prisma.bookingLink.findFirst({
    where: { ownerId: owner.id, previousSlugs: { has: slug }, deletedAt: null },
  });
  if (renamed) return { found: true, link: { ...renamed, owner }, renamedFrom: slug };
  return { found: false };
}

export async function listPublicLinks(handle: string): Promise<{ host: LinkOwner; links: PublicLinkView[] } | null> {
  const owner = await findOwnerByHandle(handle);
  if (!owner) return null;
  const links = await prisma.bookingLink.findMany({
    where: { ownerId: owner.id, listed: true, deletedAt: null, pausedAt: null },
    orderBy: { createdAt: "asc" },
  });
  return { host: owner, links: links.map((l) => toPublicLinkView(l, owner)) };
}

export function unavailableReason(link: Pick<BookingLink, "pausedAt" | "deletedAt">): BookingErrorCode | null {
  if (link.deletedAt) return "not_found";
  if (link.pausedAt) return "paused";
  return null;
}
