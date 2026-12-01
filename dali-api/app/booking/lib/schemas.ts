import { z } from "zod";
import {
  AUDIENCES,
  BOOKING_DURATIONS,
  LINK_KINDS,
  LOCATION_KINDS,
  MAX_NOTE_LENGTH,
  MAX_SEATS,
} from "~/booking/lib/types";

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const windowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .refine((w) => w.endMinute > w.startMinute, { message: "A window must end after it starts." });

const duration = z
  .number()
  .int()
  .refine((n) => (BOOKING_DURATIONS as readonly number[]).includes(n), { message: "Pick a listed length." });

export const hostLinkInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  slug: z.string().trim().toLowerCase().max(60).optional(),
  description: z.string().trim().max(2000).nullish(),
  kind: z.enum(LINK_KINDS).optional(),
  durations: z.array(duration).min(1).max(BOOKING_DURATIONS.length).optional(),
  seats: z.number().int().min(1).max(MAX_SEATS).optional(),
  locationKind: z.enum(LOCATION_KINDS).optional(),
  locationText: z.string().trim().max(200).nullish(),
  roomId: z.string().min(1).max(100).nullish(),
  useWorkingHours: z.boolean().optional(),
  windows: z.array(windowSchema).max(28).optional(),
  minNoticeMin: z.number().int().min(0).max(30 * 24 * 60).optional(),
  maxDaysAhead: z.number().int().min(1).max(365).optional(),
  bufferMin: z.number().int().min(0).max(120).optional(),
  dailyCap: z.number().int().min(1).max(50).nullish(),
  audience: z.enum(AUDIENCES).optional(),
  listed: z.boolean().optional(),
  artSalt: z.string().trim().max(40).nullish(),
});

export const hostLinkUpdateSchema = hostLinkInputSchema.partial();

const timezone = z.string().min(1).max(64);

export const holdRequestSchema = z.object({
  start: z.string().datetime(),
  durationMin: z.number().int().min(5).max(480),
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().toLowerCase().max(254).regex(EMAIL).optional(),
  note: z.string().trim().max(MAX_NOTE_LENGTH).nullish(),
  timezone,
});

export const verifyRequestSchema = z.object({
  bookingId: z.string().min(1).max(100),
  code: z.string().regex(/^\d{6}$/),
});

export const manageActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reschedule"), start: z.string().datetime() }),
  z.object({ action: z.literal("cancel"), note: z.string().trim().max(500).nullish() }),
]);

export const deleteLinkSchema = z.object({
  upcoming: z.enum(["keep", "cancel"]).default("keep"),
  note: z.string().trim().max(500).nullish(),
});

export const hostCancelSchema = z.object({ note: z.string().trim().max(500).nullish() });

export const slotsQuerySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  durationMin: z.coerce.number().int().min(5).max(480).optional(),
});

export const linkActionSchema = z.object({ action: z.enum(["duplicate", "pause", "resume"]) });
export const resendRequestSchema = z.object({ bookingId: z.string().min(1).max(100) });
