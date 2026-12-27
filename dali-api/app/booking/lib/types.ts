export const BOOKING_DURATIONS = [15, 30, 45, 60, 90] as const;
export const DURATION_STEP = 5;
export const MAX_DURATION = 480;
export const MAX_DURATIONS = 8;
export const HOLD_TTL_MINUTES = 10;
export const HOLD_TTL_SECONDS = HOLD_TTL_MINUTES * 60;
export const CODE_LENGTH = 6;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_MAX_SENDS = 3;
export const MAX_UPCOMING_PER_EMAIL = 3;
export const MAX_HOLDS_PER_IP_PER_HOUR = 10;
export const IP_WINDOW_MS = 60 * 60_000;
export const MAX_SEATS = 50;
export const MAX_NOTE_LENGTH = 1000;
export const MAX_RANGE_DAYS = 45;
export const LINK_KINDS = ["OneOnOne", "OfficeHours"] as const;
export const AUDIENCES = ["AnyoneWithLink", "MembersOnly"] as const;
export const LOCATION_KINDS = ["Meet", "InPerson", "Phone"] as const;

export type BookingLinkKindName = (typeof LINK_KINDS)[number];
export type BookingAudienceName = (typeof AUDIENCES)[number];
export type BookingLocationKindName = (typeof LOCATION_KINDS)[number];
export type BookingStatusName = "Held" | "Confirmed" | "Cancelled";

export type BookingWindow = { dayOfWeek: number; startMinute: number; endMinute: number };

export type Slot = {
  start: string;
  end: string;
  seatsLeft: number;
  full: boolean;
};

export type SlotsResult = {
  durationMin: number;
  hostTimezone: string;
  slots: Slot[];
};

export type LinkUnavailableReason = "paused" | "no_times" | "members_only";

export type PublicLinkView = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  kind: BookingLinkKindName;
  durations: number[];
  seats: number;
  locationKind: BookingLocationKindName;
  locationText: string | null;
  audience: BookingAudienceName;
  maxDaysAhead: number;
  artSalt: string | null;
  host: { id: string; handle: string | null; name: string; photoUrl: string | null; timezone: string };
  bookingPageUrl: string;
};

export type HostLinkView = {
  id: string;
  slug: string;
  previousSlugs: string[];
  title: string;
  description: string | null;
  kind: BookingLinkKindName;
  durations: number[];
  seats: number;
  locationKind: BookingLocationKindName;
  locationText: string | null;
  roomId: string | null;
  useWorkingHours: boolean;
  windows: BookingWindow[];
  minNoticeMin: number;
  maxDaysAhead: number;
  bufferMin: number;
  dailyCap: number | null;
  audience: BookingAudienceName;
  listed: boolean;
  artSalt: string | null;
  pausedAt: string | null;
  upcomingCount: number;
  nextBookingAt: string | null;
  url: string;
  createdAt: string;
};

export type HostLinkInput = {
  title: string;
  slug?: string;
  description?: string | null;
  kind?: BookingLinkKindName;
  durations?: number[];
  seats?: number;
  locationKind?: BookingLocationKindName;
  locationText?: string | null;
  roomId?: string | null;
  useWorkingHours?: boolean;
  windows?: BookingWindow[];
  minNoticeMin?: number;
  maxDaysAhead?: number;
  bufferMin?: number;
  dailyCap?: number | null;
  audience?: BookingAudienceName;
  listed?: boolean;
  artSalt?: string | null;
};

export type HoldRequest = {
  start: string;
  durationMin: number;
  name?: string;
  email?: string;
  note?: string | null;
  timezone: string;
};

export type HoldResponse =
  | { ok: true; bookingId: string; heldUntil: string; needsCode: boolean; booking?: ManageView; manageToken?: string }
  | { ok: false; error: BookingErrorCode };

export type VerifyRequest = { bookingId: string; code: string };

export type VerifyResponse =
  | { ok: true; booking: ManageView; manageToken?: string }
  | { ok: false; error: BookingErrorCode; attemptsLeft?: number };

export type ManageView = {
  bookingId: string;
  status: BookingStatusName;
  start: string;
  end: string;
  durationMin: number;
  guestName: string;
  timezone: string;
  link: PublicLinkView;
  meetingUrl: string | null;
  location: string | null;
  cancelledBy: "Guest" | "Host" | null;
  canReschedule: boolean;
};

export type BookingErrorCode =
  | "not_found"
  | "paused"
  | "members_only"
  | "invalid"
  | "slot_taken"
  | "slot_unavailable"
  | "too_many_upcoming"
  | "rate_limited"
  | "daily_cap"
  | "hold_expired"
  | "bad_code"
  | "too_many_attempts"
  | "code_expired"
  | "already_cancelled"
  | "in_the_past";

export type SlotsResponse = SlotsResult & { reason: "no_times" | null };

export type UnavailableResponse = {
  ok: false;
  error: BookingErrorCode;
  host?: { name: string; email: string; bookingPageUrl: string } | null;
};

export type LinkPageResponse =
  | {
      ok: true;
      link: PublicLinkView;
      viewer: { signedIn: boolean; isMember: boolean; name: string | null; email: string | null };
      renamedFrom: string | null;
    }
  | UnavailableResponse;
