import type { BookingErrorCode } from "~/booking/lib/types";

export const BACK_TO_TIMES: BookingErrorCode[] = ["slot_taken", "slot_unavailable", "hold_expired", "daily_cap", "in_the_past"];

export function errorMessage(error: BookingErrorCode, attemptsLeft?: number): string {
  switch (error) {
    case "bad_code":
      return attemptsLeft !== undefined
        ? `That code did not match. ${attemptsLeft} ${attemptsLeft === 1 ? "try" : "tries"} left.`
        : "That code did not match.";
    case "too_many_attempts":
      return "Too many wrong codes. A new code starts the count again.";
    case "code_expired":
      return "That code has expired. A new code can be sent below.";
    case "hold_expired":
      return "The held time ran out. The open times are listed again.";
    case "slot_taken":
    case "slot_unavailable":
    case "daily_cap":
      return "That time was just taken. The other times are still open.";
    case "in_the_past":
      return "That time has already passed.";
    case "too_many_upcoming":
      return "This email already has the most bookings allowed for this link.";
    case "rate_limited":
      return "Too many tries from this connection. Waiting a few minutes helps.";
    case "members_only":
      return "This link is for DALI members only.";
    case "invalid":
      return "The name or email looks incomplete.";
    default:
      return "Something went wrong. Trying again usually works.";
  }
}
