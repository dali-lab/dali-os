export const UNREACHABLE_RECONNECT_TEXT =
  "DALI OS can't reach this meeting in Google Calendar, so changes made there aren't showing up.";
export const UNREACHABLE_OTHER_TEXT =
  "DALI OS can't reach this meeting in Google Calendar. It may have been moved to a calendar your account can't open.";
export const MAYBE_DELETED_TEXT =
  "This meeting may have been deleted in Google Calendar. DALI OS left it as it is.";

export const updatedFromGoogleText = (what: "Time" | "Title" | "Guests" | null, relative: string): string =>
  what ? `${what} updated from Google Calendar ${relative}` : `Updated from Google Calendar ${relative}`;
