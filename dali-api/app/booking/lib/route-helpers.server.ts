import { requireAuth } from "~/lib/auth";
import { withCors } from "~/lib/cors";
import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getClientIp } from "~/lib/rate-limit";
import { parseJson } from "~/lib/validate";
import type { z } from "zod";
import { findOwnerByHandle, ownerName, ownerPath, ownerReplyEmail, resolveLink, type LinkWithOwner } from "~/booking/lib/links.server";
import { unavailableReason } from "~/booking/lib/links.server";
import type { Viewer } from "~/booking/lib/booking.server";
import type { BookingErrorCode, UnavailableResponse } from "~/booking/lib/types";
import { getFrontendUrl } from "~/lib/app-env";

const STATUS: Record<BookingErrorCode, number> = {
  flag_off: 404,
  not_found: 404,
  paused: 404,
  members_only: 403,
  invalid: 400,
  slot_taken: 409,
  slot_unavailable: 409,
  too_many_upcoming: 429,
  rate_limited: 429,
  daily_cap: 409,
  hold_expired: 410,
  bad_code: 400,
  too_many_attempts: 429,
  code_expired: 410,
  already_cancelled: 409,
  in_the_past: 400,
};

export const statusForError = (error: BookingErrorCode) => STATUS[error];

export function reply(request: Request, body: unknown, status = 200): Response {
  return withCors(request, Response.json(body, { status }));
}

export function replyError(request: Request, error: BookingErrorCode, extra: Record<string, unknown> = {}): Response {
  return reply(request, { ok: false, error, ...extra }, statusForError(error));
}

export async function bookingFlagOn(userId: string, request: Request): Promise<boolean> {
  const roles = await getUserRoles(userId, request);
  return isFeatureEnabled("booking-links", userId, roles, request);
}

export async function requireHost(
  request: Request,
): Promise<{ ok: true; userId: string } | { ok: false; response: Response }> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  if (!(await bookingFlagOn(auth.user.sub, request))) {
    return { ok: false, response: replyError(request, "flag_off") };
  }
  return { ok: true, userId: auth.user.sub };
}

export async function viewerFrom(request: Request): Promise<Viewer | null> {
  const auth = await requireAuth(request);
  if (!auth.ok) return null;
  const userId = auth.user.sub;
  const [user, roles] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, email: true, daliEmail: true, dartmouthEmail: true },
    }),
    getUserRoles(userId, request),
  ]);
  if (!user) return null;
  return {
    userId,
    name: `${user.firstName} ${user.lastName}`.trim(),
    email: (user.daliEmail ?? user.dartmouthEmail ?? user.email ?? "").toLowerCase(),
    isMember: roles.isLabMemberOrAlum,
  };
}

export function clientIp(request: Request): string | null {
  const ip = getClientIp(request);
  return ip === "unknown" ? null : ip;
}

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const body = await parseJson(request, schema);
  return body instanceof Response ? withCors(request, body) : body;
}

export type ResolvedGuestLink =
  | { ok: true; link: LinkWithOwner; renamedFrom: string | null }
  | { ok: false; response: Response };

export function hostContact(link: Pick<LinkWithOwner, "owner">): NonNullable<UnavailableResponse["host"]> {
  const owner = link.owner;
  return {
    name: ownerName(owner),
    email: ownerReplyEmail(owner),
    bookingPageUrl: `${getFrontendUrl()}/book/${ownerPath(owner)}`,
  };
}

export async function resolveGuestLink(
  request: Request,
  handle: string,
  slug: string,
  opts: { allowPaused?: boolean } = {},
): Promise<ResolvedGuestLink> {
  const resolved = await resolveLink(handle, slug);
  if (!resolved.found) return { ok: false, response: replyError(request, "not_found") };
  const { link } = resolved;
  if (!(await bookingFlagOn(link.ownerId, request))) {
    return { ok: false, response: replyError(request, "flag_off") };
  }
  const unavailable = unavailableReason(link);
  if (unavailable && !(opts.allowPaused && unavailable === "paused")) {
    return { ok: false, response: replyError(request, unavailable, { host: hostContact(link) }) };
  }
  return { ok: true, link, renamedFrom: resolved.renamedFrom };
}

export async function resolveGuestOwner(request: Request, handle: string) {
  const owner = await findOwnerByHandle(handle);
  if (!owner || !(await bookingFlagOn(owner.id, request))) return null;
  return owner;
}
