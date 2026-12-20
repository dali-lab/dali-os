import type { LayerVisibility } from "~/calendar/lib/layers";
import type { LoaderData } from "~/calendar/lib/types";

export type CalendarAccess = { canBookRooms: boolean; canLogTime: boolean };

export function calendarAccess(data: Pick<LoaderData, "hasDirectory" | "myRoles">): CalendarAccess {
  return {
    canBookRooms: data.hasDirectory,
    canLogTime: data.hasDirectory || data.myRoles.length > 0,
  };
}

export function visibleLayers(layers: LayerVisibility, access: CalendarAccess): LayerVisibility {
  return access.canLogTime || !layers.logged ? layers : { ...layers, logged: false };
}

const RETRY = "Couldn't connect that Google account. Try again.";

const CAL_LINK_ERROR_MESSAGES: Record<string, string> = {
  calendar_scope_denied:
    "Calendar access wasn't granted. Reconnect the account and allow the Calendar permission.",
  no_refresh_token:
    "Google didn't grant offline access. Reconnect the account and choose Allow when prompted.",
  auth_failed: RETRY,
  state_mismatch: RETRY,
  token_exchange_failed: RETRY,
  no_email: "Couldn't read that Google account's email. Try again.",
  not_configured: "Connecting Google calendars isn't available right now. Try again later.",
};

export function calendarLinkErrorMessage(code: string): string {
  return Object.hasOwn(CAL_LINK_ERROR_MESSAGES, code) ? CAL_LINK_ERROR_MESSAGES[code] : RETRY;
}
