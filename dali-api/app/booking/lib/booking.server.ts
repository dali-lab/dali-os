import { randomUUID } from "node:crypto";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEvents } from "~/lib/events/emit.server";
import { createScheduledMeeting, updateScheduledMeeting, cancelScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";
import { APPLICATION_TZ, isValidTimezone, pickUserTimezone } from "~/lib/timezone";
import type { Booking, BookingLink } from "~/generated/prisma/client";
import {
  codeMatches,
  generateCode,
  generateManageToken,
  hashCode,
  hashManageToken,
} from "~/booking/lib/booking-crypto.server";
import {
  notifyHost,
  sendBookingCode,
  sendGuestEmail,
  type BookingMailContext,
} from "~/booking/lib/booking-email.server";
import {
  OWNER_SELECT,
  ownerName,
  ownerPath,
  ownerReplyEmail,
  toPublicLinkView,
  unavailableReason,
  withDisplayPhoto,
  type LinkOwner,
  type LinkWithOwner,
} from "~/booking/lib/links.server";
import { dayKey, isActiveBooking, loadSlots, type SlotLinkRow } from "~/booking/lib/slots.server";
import {
  CODE_MAX_ATTEMPTS,
  CODE_MAX_SENDS,
  HOLD_TTL_MINUTES,
  IP_WINDOW_MS,
  MAX_HOLDS_PER_IP_PER_HOUR,
  MAX_NOTE_LENGTH,
  MAX_UPCOMING_PER_EMAIL,
  type BookingErrorCode,
  type HoldRequest,
  type HoldResponse,
  type ManageView,
  type VerifyResponse,
} from "~/booking/lib/types";

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MINUTE = 60_000;

export type Viewer = { userId: string; name: string; email: string; isMember: boolean };

type Db = Pick<
  typeof prisma,
  "booking" | "$executeRaw"
>;

type BookingRow = Booking & {
  link: LinkWithOwner;
  scheduledMeeting: {
    meetingUrl: string | null;
    title: string;
    guestEmails: string[];
    participantUserIds: string[];
  } | null;
};

const BOOKING_INCLUDE = {
  link: { include: { owner: { select: OWNER_SELECT } } },
  scheduledMeeting: { select: { meetingUrl: true, title: true, guestEmails: true, participantUserIds: true } },
} as const;

function memberGuestId(b: Pick<Booking, "guestUserId"> & { link: { ownerId: string } }): string | null {
  return b.guestUserId && b.guestUserId !== b.link.ownerId ? b.guestUserId : null;
}

function meetingScope(participantUserIds: string[]) {
  return participantUserIds.length > 0
    ? { type: "UserList" as const, participantUserIds }
    : { type: "None" as const };
}

const end = (start: Date, durationMin: number) => new Date(start.getTime() + durationMin * MINUTE);

async function lockHost(tx: Pick<typeof prisma, "$executeRaw">, ownerId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-host:${ownerId}`}))`;
}

export type SlotConflict = "slot_taken" | "daily_cap";

export async function findSlotConflict(
  tx: Db,
  link: Pick<BookingLink, "id" | "ownerId" | "kind" | "seats" | "bufferMin" | "dailyCap">,
  start: Date,
  durationMin: number,
  hostTimezone: string,
  now: Date,
  excludeBookingId?: string,
): Promise<SlotConflict | null> {
  const bufferMs = link.bufferMin * MINUTE;
  const slotEnd = end(start, durationMin);
  const rows = await tx.booking.findMany({
    where: {
      link: { ownerId: link.ownerId },
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      status: { in: ["Held", "Confirmed"] },
      startTime: { lt: new Date(slotEnd.getTime() + 36 * 60 * MINUTE) },
      OR: [{ status: "Confirmed" }, { heldUntil: { gt: now } }],
    },
    select: { linkId: true, startTime: true, durationMinutes: true, status: true, heldUntil: true },
  });
  const active = rows.filter((r) => isActiveBooking(r, now));

  let sharedSeats = 0;
  for (const b of active) {
    const bEnd = end(b.startTime, b.durationMinutes);
    const sameSlot =
      link.kind === "OfficeHours" &&
      b.linkId === link.id &&
      b.startTime.getTime() === start.getTime() &&
      b.durationMinutes === durationMin;
    if (sameSlot) {
      sharedSeats += 1;
      continue;
    }
    const pad = link.kind === "OfficeHours" && b.linkId === link.id ? 0 : bufferMs;
    if (b.startTime.getTime() < slotEnd.getTime() + pad && bEnd.getTime() > start.getTime() - pad) {
      return "slot_taken";
    }
  }
  if (link.kind === "OfficeHours" ? sharedSeats >= link.seats : false) return "slot_taken";

  if (link.dailyCap !== null) {
    const day = dayKey(start, hostTimezone);
    const sameDay = active.filter((b) => b.linkId === link.id && dayKey(b.startTime, hostTimezone) === day);
    if (sameDay.length >= link.dailyCap) return "daily_cap";
  }
  return null;
}

function hostTimezoneOf(owner: LinkOwner) {
  return pickUserTimezone(owner.timeZone, APPLICATION_TZ);
}

function whereText(link: BookingLink, meetingUrl: string | null): string | null {
  if (link.locationKind === "Meet") return meetingUrl;
  if (link.locationKind === "Phone") return link.locationText ? `Phone: ${link.locationText}` : null;
  return link.locationText;
}

function mailContext(b: BookingRow, meetingUrl: string | null): BookingMailContext & { slug: string } {
  const owner = b.link.owner;
  return {
    bookingId: b.id,
    guestName: b.guestName,
    guestEmail: b.guestEmail,
    guestTimezone: b.timezone,
    start: b.startTime,
    durationMin: b.durationMinutes,
    linkTitle: b.link.title,
    hostName: ownerName(owner),
    hostEmail: ownerReplyEmail(owner),
    hostTimezone: hostTimezoneOf(owner),
    hostPath: ownerPath(owner),
    where: b.link.locationKind === "Meet" ? (meetingUrl ? "Google Meet" : null) : whereText(b.link, null),
    joinUrl: b.link.locationKind === "Meet" ? meetingUrl : null,
    slug: b.link.slug,
  };
}

export function toManageView(b: BookingRow, now = new Date()): ManageView {
  const meetingUrl = b.scheduledMeeting?.meetingUrl ?? null;
  return {
    bookingId: b.id,
    status: b.status,
    start: b.startTime.toISOString(),
    end: end(b.startTime, b.durationMinutes).toISOString(),
    durationMin: b.durationMinutes,
    guestName: b.guestName,
    timezone: b.timezone,
    link: toPublicLinkView(b.link, b.link.owner),
    meetingUrl,
    location: whereText(b.link, meetingUrl),
    cancelledBy: b.cancelledBy,
    canReschedule:
      b.status === "Confirmed" && b.startTime.getTime() > now.getTime() && !unavailableReason(b.link),
  };
}

async function loadBooking(where: { id: string } | { manageTokenHash: string }): Promise<BookingRow | null> {
  const row = (await prisma.booking.findUnique({ where, include: BOOKING_INCLUDE })) as BookingRow | null;
  return row && { ...row, link: { ...row.link, owner: await withDisplayPhoto(row.link.owner) } };
}

export async function getManageView(token: string, now = new Date()): Promise<ManageView | null> {
  const booking = await loadBooking({ manageTokenHash: hashManageToken(token) });
  return booking && booking.status !== "Held" ? toManageView(booking, now) : null;
}

export async function findBookingByToken(token: string): Promise<BookingRow | null> {
  const booking = await loadBooking({ manageTokenHash: hashManageToken(token) });
  return booking && booking.status !== "Held" ? booking : null;
}

export type HoldArgs = {
  link: LinkWithOwner;
  request: HoldRequest;
  viewer: Viewer | null;
  ip: string | null;
  now?: Date;
};

export async function holdSlot(args: HoldArgs): Promise<HoldResponse> {
  const { link, viewer, request } = args;
  const now = args.now ?? new Date();
  const unavailable = unavailableReason(link);
  if (unavailable) return { ok: false, error: unavailable };
  if (link.audience === "MembersOnly" && !viewer?.isMember) return { ok: false, error: "members_only" };
  if (!link.durations.includes(request.durationMin)) return { ok: false, error: "invalid" };
  if (!isValidTimezone(request.timezone)) return { ok: false, error: "invalid" };

  const start = new Date(request.start);
  if (Number.isNaN(start.getTime())) return { ok: false, error: "invalid" };
  if (start.getTime() <= now.getTime()) return { ok: false, error: "in_the_past" };

  const guestName = (viewer?.name ?? request.name ?? "").trim();
  const guestEmail = (viewer?.email ?? request.email ?? "").trim().toLowerCase();
  if (!guestName || !EMAIL.test(guestEmail)) return { ok: false, error: "invalid" };
  const note = request.note?.trim().slice(0, MAX_NOTE_LENGTH) || null;

  const slots = await loadSlots(link as unknown as SlotLinkRow, {
    durationMin: request.durationMin,
    rangeStart: start,
    rangeEnd: end(start, request.durationMin),
    now,
  });
  const slot = slots.slots.find((s) => s.start === start.toISOString());
  if (!slot || slot.full) return { ok: false, error: "slot_unavailable" };

  const bookingId = randomUUID();
  const code = viewer ? null : generateCode();
  const heldUntil = new Date(now.getTime() + HOLD_TTL_MINUTES * MINUTE);
  const hostTimezone = slots.hostTimezone;

  const outcome = await prisma.$transaction(async (tx) => {
    await lockHost(tx, link.ownerId);

    if (args.ip) {
      const recent = await tx.booking.count({
        where: { ip: args.ip, createdAt: { gte: new Date(now.getTime() - IP_WINDOW_MS) } },
      });
      if (recent >= MAX_HOLDS_PER_IP_PER_HOUR) return "rate_limited" as const;
    }
    const upcoming = await tx.booking.count({
      where: {
        linkId: link.id,
        guestEmail,
        startTime: { gt: now },
        OR: [{ status: "Confirmed" }, { status: "Held", heldUntil: { gt: now } }],
      },
    });
    if (upcoming >= MAX_UPCOMING_PER_EMAIL) return "too_many_upcoming" as const;

    const conflict = await findSlotConflict(tx, link, start, request.durationMin, hostTimezone, now);
    if (conflict) return conflict;

    await tx.booking.create({
      data: {
        id: bookingId,
        linkId: link.id,
        startTime: start,
        durationMinutes: request.durationMin,
        guestName,
        guestEmail,
        guestUserId: viewer?.userId ?? null,
        note,
        timezone: request.timezone,
        ip: args.ip,
        status: "Held",
        heldUntil,
        ...(code
          ? { codeHash: hashCode(bookingId, code), codeExpiresAt: heldUntil, codeSends: 1 }
          : { verifiedAt: now }),
      },
    });
    return "ok" as const;
  });
  if (outcome !== "ok") return { ok: false, error: outcome };

  if (!viewer) {
    try {
      await sendBookingCode({ bookingId, email: guestEmail, code: code!, hostName: ownerName(link.owner) });
    } catch (err) {
      console.error(`booking ${bookingId}: code email failed`, err);
    }
    return { ok: true, bookingId, heldUntil: heldUntil.toISOString(), needsCode: true };
  }

  const confirmed = await confirmHeldBooking(bookingId, { recheck: false, now });
  if (!confirmed.ok) return { ok: false, error: confirmed.error };
  return {
    ok: true,
    bookingId,
    heldUntil: heldUntil.toISOString(),
    needsCode: false,
    booking: confirmed.booking,
    manageToken: confirmed.manageToken,
  };
}

export async function resendCode(args: {
  bookingId: string;
  now?: Date;
}): Promise<{ ok: true } | { ok: false; error: BookingErrorCode }> {
  const now = args.now ?? new Date();
  const b = await loadBooking({ id: args.bookingId });
  if (!b || b.status !== "Held" || b.verifiedAt) return { ok: false, error: "not_found" };
  if (!b.heldUntil || b.heldUntil.getTime() <= now.getTime()) return { ok: false, error: "hold_expired" };
  if (b.codeSends >= CODE_MAX_SENDS) return { ok: false, error: "rate_limited" };
  const code = generateCode();
  const claimed = await prisma.booking.updateMany({
    where: { id: b.id, status: "Held", codeSends: b.codeSends },
    data: { codeHash: hashCode(b.id, code), codeAttempts: 0, codeSends: { increment: 1 } },
  });
  if (claimed.count !== 1) return { ok: false, error: "rate_limited" };
  await sendBookingCode({ bookingId: b.id, email: b.guestEmail, code, hostName: ownerName(b.link.owner) });
  return { ok: true };
}

export type ConfirmResult =
  | { ok: true; manageToken: string; booking: ManageView }
  | { ok: false; error: BookingErrorCode };

export async function verifyAndConfirm(args: {
  bookingId: string;
  code: string;
  now?: Date;
}): Promise<VerifyResponse & { manageToken?: string }> {
  const now = args.now ?? new Date();
  const b = await loadBooking({ id: args.bookingId });
  if (!b || b.status === "Cancelled" || !b.codeHash) return { ok: false, error: "not_found" };
  if (b.status === "Confirmed") return { ok: false, error: "invalid" };
  if (!b.heldUntil || b.heldUntil.getTime() <= now.getTime()) return { ok: false, error: "hold_expired" };
  if (b.codeAttempts >= CODE_MAX_ATTEMPTS) return { ok: false, error: "too_many_attempts", attemptsLeft: 0 };
  if (b.codeExpiresAt && b.codeExpiresAt.getTime() <= now.getTime()) return { ok: false, error: "code_expired" };

  const attempt = await prisma.booking.updateMany({
    where: { id: b.id, status: "Held", codeAttempts: b.codeAttempts },
    data: { codeAttempts: { increment: 1 } },
  });
  if (attempt.count !== 1) return { ok: false, error: "too_many_attempts", attemptsLeft: 0 };

  if (!codeMatches(b.id, args.code, b.codeHash)) {
    const attemptsLeft = Math.max(0, CODE_MAX_ATTEMPTS - (b.codeAttempts + 1));
    return { ok: false, error: attemptsLeft === 0 ? "too_many_attempts" : "bad_code", attemptsLeft };
  }

  await prisma.booking.update({ where: { id: b.id }, data: { verifiedAt: now } });
  const confirmed = await confirmHeldBooking(b.id, { recheck: true, now });
  if (!confirmed.ok) return { ok: false, error: confirmed.error };
  return { ok: true, booking: confirmed.booking, manageToken: confirmed.manageToken };
}

async function organizerLinkFor(ownerId: string) {
  return prisma.userCalendarLink.findFirst({
    where: { userId: ownerId, provider: "Google", enabled: true },
    orderBy: [{ primary: "desc" }, { linkedAt: "asc" }],
    select: { id: true, externalEmail: true },
  });
}

async function siblingMeetingId(b: BookingRow, start: Date): Promise<string | null> {
  if (b.link.kind !== "OfficeHours") return null;
  const sibling = await prisma.booking.findFirst({
    where: {
      linkId: b.linkId,
      id: { not: b.id },
      status: "Confirmed",
      startTime: start,
      durationMinutes: b.durationMinutes,
      scheduledMeetingId: { not: null },
    },
    select: { scheduledMeetingId: true },
  });
  return sibling?.scheduledMeetingId ?? null;
}

async function addGuestToMeeting(meetingId: string, b: BookingRow): Promise<boolean> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      title: true,
      durationMinutes: true,
      selectedAt: true,
      guestEmails: true,
      participantUserIds: true,
      status: true,
    },
  });
  if (!meeting || meeting.status === "Cancelled" || !meeting.selectedAt) return false;
  const memberId = memberGuestId(b);
  const result = await updateScheduledMeeting(meetingId, b.link.ownerId, {
    title: meeting.title,
    durationMinutes: meeting.durationMinutes,
    scope: meetingScope(
      memberId ? [...new Set([...meeting.participantUserIds, memberId])] : meeting.participantUserIds,
    ),
    startTime: meeting.selectedAt.toISOString(),
    guestEmails: memberId ? meeting.guestEmails : [...new Set([...meeting.guestEmails, b.guestEmail])],
  });
  return result.ok;
}

async function attachMeeting(b: BookingRow, start: Date): Promise<{ meetingId: string | null; meetingUrl: string | null }> {
  const owner = b.link.owner;
  const sibling = await siblingMeetingId(b, start);
  if (sibling && (await addGuestToMeeting(sibling, b))) {
    const meeting = await prisma.scheduledMeeting.findUnique({ where: { id: sibling }, select: { meetingUrl: true } });
    return { meetingId: sibling, meetingUrl: meeting?.meetingUrl ?? null };
  }

  const organizerLink = await organizerLinkFor(owner.id);
  const memberId = memberGuestId(b);
  const isOfficeHours = b.link.kind === "OfficeHours";
  const descriptionParts = [
    b.link.description,
    !isOfficeHours && b.note ? `Note from ${b.guestName}: ${b.note}` : null,
  ].filter(Boolean);
  const created = await createScheduledMeeting({
    source: "booking",
    organizerId: owner.id,
    organizerEmail: organizerLink?.externalEmail ?? ownerReplyEmail(owner),
    title: isOfficeHours ? b.link.title : `${b.link.title} with ${b.guestName}`,
    durationMinutes: b.durationMinutes,
    scope: meetingScope(memberId ? [memberId] : []),
    startTime: start.toISOString(),
    organizerCalendarLinkId: organizerLink?.id ?? null,
    location: b.link.locationKind === "Meet" ? null : whereText(b.link, null),
    description: descriptionParts.length ? descriptionParts.join("\n\n") : null,
    addMeet: b.link.locationKind === "Meet",
    guestEmails: memberId ? [] : [b.guestEmail],
    ...(isOfficeHours ? { guestsCanSeeOtherGuests: false } : {}),
  });
  if (!created.ok) throw new Error(created.error);
  if (created.gcalError) console.error(`booking ${b.id}: Google invite failed: ${created.gcalError}`);
  return { meetingId: created.meeting.id, meetingUrl: created.meeting.meetingUrl ?? null };
}

export async function confirmHeldBooking(
  bookingId: string,
  opts: { recheck: boolean; now?: Date },
): Promise<ConfirmResult> {
  const now = opts.now ?? new Date();
  const b = await loadBooking({ id: bookingId });
  if (!b || b.status !== "Held") return { ok: false, error: "not_found" };
  if (!b.heldUntil || b.heldUntil.getTime() <= now.getTime()) return { ok: false, error: "hold_expired" };
  const unavailable = unavailableReason(b.link);
  if (unavailable) return { ok: false, error: unavailable };
  const hostTimezone = hostTimezoneOf(b.link.owner);

  if (opts.recheck) {
    const slots = await loadSlots(b.link as unknown as SlotLinkRow, {
      durationMin: b.durationMinutes,
      rangeStart: b.startTime,
      rangeEnd: end(b.startTime, b.durationMinutes),
      now,
      excludeBookingId: b.id,
    });
    const slot = slots.slots.find((s) => s.start === b.startTime.toISOString());
    if (!slot || slot.full) {
      await releaseHold(b.id);
      return { ok: false, error: "slot_unavailable" };
    }
  }

  const manageToken = generateManageToken();
  const claim = await withEvents(async (tx) => {
    await lockHost(tx, b.link.ownerId);
    const conflict = await findSlotConflict(tx, b.link, b.startTime, b.durationMinutes, hostTimezone, now, b.id);
    if (conflict) return conflict;
    const updated = await tx.booking.updateMany({
      where: { id: b.id, status: "Held", heldUntil: { gt: now } },
      data: {
        status: "Confirmed",
        heldUntil: null,
        codeHash: null,
        manageTokenHash: hashManageToken(manageToken),
        verifiedAt: b.verifiedAt ?? now,
      },
    });
    if (updated.count !== 1) return "hold_expired" as const;
    await emit(tx, {
      type: "booking.confirmed",
      entityId: b.id,
      actor: SYSTEM,
      data: { linkId: b.linkId },
    });
    return "ok" as const;
  });
  if (claim !== "ok") {
    if (claim === "slot_taken" || claim === "daily_cap") await releaseHold(b.id);
    return { ok: false, error: claim === "slot_taken" ? "slot_unavailable" : claim };
  }

  let attached: { meetingId: string | null; meetingUrl: string | null };
  try {
    attached = await attachMeeting(b, b.startTime);
  } catch (err) {
    console.error(`booking ${b.id}: meeting create failed`, err);
    await withEvents(async (tx) => {
      await tx.booking.update({
        where: { id: b.id },
        data: { status: "Cancelled", cancelledAt: now, manageTokenHash: null },
      });
      await emit(tx, {
        type: "booking.cancelled",
        entityId: b.id,
        actor: SYSTEM,
        data: { linkId: b.linkId, by: "System" },
      });
    });
    return { ok: false, error: "slot_unavailable" };
  }
  if (attached.meetingId) {
    await prisma.booking.update({ where: { id: b.id }, data: { scheduledMeetingId: attached.meetingId } });
  }

  const fresh = (await loadBooking({ id: b.id })) as BookingRow;
  const ctx = mailContext(fresh, attached.meetingUrl);
  try {
    await sendGuestEmail({ kind: "guest.confirmed", ctx, manageToken });
    await notifyHost({
      kind: "created",
      hostUserId: fresh.link.ownerId,
      ctx,
      note: fresh.note,
    });
  } catch (err) {
    console.error(`booking ${b.id}: confirmation mail failed`, err);
  }
  return { ok: true, manageToken, booking: toManageView(fresh, now) };
}

async function releaseHold(bookingId: string) {
  await prisma.booking.updateMany({
    where: { id: bookingId, status: "Held" },
    data: { status: "Cancelled", cancelledAt: new Date(), codeHash: null },
  });
}

export type ActionResult =
  | { ok: true; booking: ManageView }
  | { ok: false; error: BookingErrorCode };

async function detachFromMeeting(b: BookingRow): Promise<void> {
  if (!b.scheduledMeetingId) return;
  const ownerId = b.link.ownerId;
  if (b.link.kind === "OfficeHours") {
    const others = await prisma.booking.count({
      where: { scheduledMeetingId: b.scheduledMeetingId, status: "Confirmed", id: { not: b.id } },
    });
    if (others > 0) {
      const meeting = await prisma.scheduledMeeting.findUnique({
        where: { id: b.scheduledMeetingId },
        select: { title: true, durationMinutes: true, selectedAt: true, guestEmails: true, participantUserIds: true },
      });
      if (meeting?.selectedAt) {
        const memberId = memberGuestId(b);
        await updateScheduledMeeting(b.scheduledMeetingId, ownerId, {
          title: meeting.title,
          durationMinutes: meeting.durationMinutes,
          scope: meetingScope(meeting.participantUserIds.filter((id) => id !== memberId)),
          startTime: meeting.selectedAt.toISOString(),
          guestEmails: meeting.guestEmails.filter((e) => e.toLowerCase() !== b.guestEmail),
        });
      }
      return;
    }
  }
  await cancelScheduledMeeting(b.scheduledMeetingId, ownerId, { sendUpdates: "all" });
}

export async function rescheduleBooking(args: {
  token: string;
  start: string;
  now?: Date;
}): Promise<ActionResult> {
  const now = args.now ?? new Date();
  const b = await findBookingByToken(args.token);
  if (!b) return { ok: false, error: "not_found" };
  if (b.status === "Cancelled") return { ok: false, error: "already_cancelled" };
  const unavailable = unavailableReason(b.link);
  if (unavailable) return { ok: false, error: unavailable };
  if (b.startTime.getTime() <= now.getTime()) return { ok: false, error: "in_the_past" };

  const start = new Date(args.start);
  if (Number.isNaN(start.getTime())) return { ok: false, error: "invalid" };
  if (start.getTime() <= now.getTime()) return { ok: false, error: "in_the_past" };
  if (start.getTime() === b.startTime.getTime()) return { ok: false, error: "invalid" };

  const slots = await loadSlots(b.link as unknown as SlotLinkRow, {
    durationMin: b.durationMinutes,
    rangeStart: start,
    rangeEnd: end(start, b.durationMinutes),
    now,
    excludeBookingId: b.id,
  });
  const slot = slots.slots.find((s) => s.start === start.toISOString());
  if (!slot || slot.full) return { ok: false, error: "slot_unavailable" };

  const previousStart = b.startTime;
  const hostTimezone = slots.hostTimezone;
  const claim = await withEvents(async (tx) => {
    await lockHost(tx, b.link.ownerId);
    const conflict = await findSlotConflict(tx, b.link, start, b.durationMinutes, hostTimezone, now, b.id);
    if (conflict) return conflict;
    await tx.booking.update({ where: { id: b.id }, data: { startTime: start } });
    await emit(tx, {
      type: "booking.rescheduled",
      entityId: b.id,
      actor: SYSTEM,
      data: { linkId: b.linkId, previousStart: previousStart.toISOString(), start: start.toISOString() },
    });
    return "ok" as const;
  });
  if (claim !== "ok") return { ok: false, error: claim === "slot_taken" ? "slot_unavailable" : claim };

  let meetingUrl = b.scheduledMeeting?.meetingUrl ?? null;
  try {
    if (b.link.kind === "OneOnOne" && b.scheduledMeetingId && b.scheduledMeeting) {
      const moved = await updateScheduledMeeting(b.scheduledMeetingId, b.link.ownerId, {
        title: b.scheduledMeeting.title,
        durationMinutes: b.durationMinutes,
        scope: meetingScope(b.scheduledMeeting.participantUserIds),
        startTime: start.toISOString(),
        guestEmails: b.scheduledMeeting.guestEmails,
      });
      if (!moved.ok) console.error(`booking ${b.id}: meeting move failed: ${moved.error}`);
    } else {
      await detachFromMeeting(b);
      const attached = await attachMeeting({ ...b, startTime: start }, start);
      await prisma.booking.update({ where: { id: b.id }, data: { scheduledMeetingId: attached.meetingId } });
      meetingUrl = attached.meetingUrl;
    }
  } catch (err) {
    console.error(`booking ${b.id}: reschedule calendar sync failed`, err);
  }

  const fresh = (await loadBooking({ id: b.id })) as BookingRow;
  const ctx = mailContext(fresh, meetingUrl ?? fresh.scheduledMeeting?.meetingUrl ?? null);
  const revision = String(Math.floor(start.getTime() / MINUTE));
  try {
    await sendGuestEmail({ kind: "guest.rescheduled", ctx, manageToken: args.token, previousStart, revision });
    await notifyHost({ kind: "rescheduled", hostUserId: fresh.link.ownerId, ctx, previousStart, revision });
  } catch (err) {
    console.error(`booking ${b.id}: reschedule mail failed`, err);
  }
  return { ok: true, booking: toManageView(fresh, now) };
}

async function cancelBooking(
  b: BookingRow,
  by: "Guest" | "Host",
  note: string | null,
): Promise<ActionResult> {
  const now = new Date();
  const wasConfirmed = b.status === "Confirmed";
  const claimed = await withEvents(async (tx) => {
    const updated = await tx.booking.updateMany({
      where: { id: b.id, status: { in: ["Held", "Confirmed"] } },
      data: { status: "Cancelled", cancelledBy: by, cancelNote: note, cancelledAt: now, heldUntil: null, codeHash: null },
    });
    if (updated.count === 1 && wasConfirmed) {
      await emit(tx, {
        type: "booking.cancelled",
        entityId: b.id,
        actor: by === "Host" ? memberActor(b.link.ownerId) : SYSTEM,
        data: { linkId: b.linkId, by },
      });
    }
    return updated;
  });
  if (claimed.count !== 1) return { ok: false, error: "already_cancelled" };

  if (wasConfirmed) {
    try {
      await detachFromMeeting(b);
    } catch (err) {
      console.error(`booking ${b.id}: meeting cancel failed`, err);
    }
    const ctx = mailContext(b, b.scheduledMeeting?.meetingUrl ?? null);
    try {
      if (by === "Guest") {
        await sendGuestEmail({ kind: "guest.cancelled", ctx });
        await notifyHost({ kind: "cancelled", hostUserId: b.link.ownerId, ctx, note });
      } else {
        await sendGuestEmail({ kind: "guest.cancelled-by-host", ctx, hostNote: note });
      }
    } catch (err) {
      console.error(`booking ${b.id}: cancel mail failed`, err);
    }
  }
  const fresh = (await loadBooking({ id: b.id })) as BookingRow;
  return { ok: true, booking: toManageView(fresh, now) };
}

export async function cancelBookingByGuest(args: {
  token: string;
  note?: string | null;
  now?: Date;
}): Promise<ActionResult> {
  const now = args.now ?? new Date();
  const b = await findBookingByToken(args.token);
  if (!b) return { ok: false, error: "not_found" };
  if (b.status === "Cancelled") return { ok: false, error: "already_cancelled" };
  if (b.startTime.getTime() <= now.getTime()) return { ok: false, error: "in_the_past" };
  return cancelBooking(b, "Guest", args.note?.trim() || null);
}

export async function cancelBookingByHost(args: {
  hostId: string;
  bookingId: string;
  note?: string | null;
}): Promise<ActionResult> {
  const b = await loadBooking({ id: args.bookingId });
  if (!b || b.link.ownerId !== args.hostId) return { ok: false, error: "not_found" };
  if (b.status === "Cancelled") return { ok: false, error: "already_cancelled" };
  return cancelBooking(b, "Host", args.note?.trim() || null);
}

export type HostBookingView = {
  id: string;
  linkId: string;
  linkTitle: string;
  status: "Held" | "Confirmed" | "Cancelled";
  start: string;
  end: string;
  durationMin: number;
  guestName: string;
  guestEmail: string;
  note: string | null;
  timezone: string;
  scheduledMeetingId: string | null;
  cancelledBy: "Guest" | "Host" | null;
  cancelNote: string | null;
};

export async function listHostBookings(
  hostId: string,
  opts: { linkId?: string; includePast?: boolean; includeCancelled?: boolean; now?: Date } = {},
): Promise<HostBookingView[]> {
  const now = opts.now ?? new Date();
  const rows = await prisma.booking.findMany({
    where: {
      link: { ownerId: hostId },
      ...(opts.linkId ? { linkId: opts.linkId } : {}),
      status: opts.includeCancelled ? { in: ["Confirmed", "Cancelled"] } : "Confirmed",
      ...(opts.includePast ? {} : { startTime: { gte: now } }),
    },
    include: { link: { select: { title: true } } },
    orderBy: { startTime: "asc" },
    take: 500,
  });
  return rows.map((r) => ({
    id: r.id,
    linkId: r.linkId,
    linkTitle: r.link.title,
    status: r.status,
    start: r.startTime.toISOString(),
    end: end(r.startTime, r.durationMinutes).toISOString(),
    durationMin: r.durationMinutes,
    guestName: r.guestName,
    guestEmail: r.guestEmail,
    note: r.note,
    timezone: r.timezone,
    scheduledMeetingId: r.scheduledMeetingId,
    cancelledBy: r.cancelledBy,
    cancelNote: r.cancelNote,
  }));
}

export async function deleteLink(args: {
  ownerId: string;
  linkId: string;
  upcoming: "keep" | "cancel";
  note?: string | null;
  now?: Date;
}): Promise<{ ok: true; cancelled: number } | { ok: false; error: "not_found" }> {
  const now = args.now ?? new Date();
  const link = await prisma.bookingLink.findUnique({ where: { id: args.linkId } });
  if (!link || link.ownerId !== args.ownerId || link.deletedAt) return { ok: false, error: "not_found" };

  let cancelled = 0;
  if (args.upcoming === "cancel") {
    const upcoming = await prisma.booking.findMany({
      where: { linkId: link.id, status: "Confirmed", startTime: { gt: now } },
      select: { id: true },
    });
    for (const { id } of upcoming) {
      const result = await cancelBookingByHost({ hostId: args.ownerId, bookingId: id, note: args.note });
      if (result.ok) cancelled += 1;
    }
  }
  await withEvents(async (tx) => {
    await tx.bookingLink.update({
      where: { id: link.id },
      data: { deletedAt: now, slug: `${link.slug}~${link.id}`.slice(0, 120), previousSlugs: [] },
    });
    await emit(tx, {
      type: "booking_link.deleted",
      entityId: link.id,
      actor: memberActor(args.ownerId),
      data: { cancelledBookings: cancelled },
    });
  });
  return { ok: true, cancelled };
}

export async function syncBookingsToMeeting(meetingId: string, actorUserId: string): Promise<void> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: { status: true, selectedAt: true, durationMinutes: true },
  });
  if (!meeting) return;

  if (meeting.status === "Cancelled") {
    const bookings = await prisma.booking.findMany({
      where: { scheduledMeetingId: meetingId, status: "Confirmed" },
      select: { id: true, linkId: true },
    });
    if (bookings.length === 0) return;
    const now = new Date();
    await withEvents(async (tx) => {
      for (const b of bookings) {
        const updated = await tx.booking.updateMany({
          where: { id: b.id, status: "Confirmed" },
          data: { status: "Cancelled", cancelledBy: "Host", cancelledAt: now },
        });
        if (updated.count !== 1) continue;
        await emit(tx, {
          type: "booking.cancelled",
          entityId: b.id,
          actor: memberActor(actorUserId),
          data: { linkId: b.linkId, by: "Host" },
        });
      }
    });
    return;
  }

  if (!meeting.selectedAt) return;
  await prisma.booking.updateMany({
    where: {
      scheduledMeetingId: meetingId,
      status: "Confirmed",
      OR: [
        { startTime: { not: meeting.selectedAt } },
        { durationMinutes: { not: meeting.durationMinutes } },
      ],
    },
    data: { startTime: meeting.selectedAt, durationMinutes: meeting.durationMinutes },
  });
}
