import type { EventMeetingDTO } from "~/calendar/lib/types";

export const STOP_TRACKING_LABEL = "Stop tracking";
export const STOP_TRACKING_DESCRIPTION =
  "Stop tracking this meeting in DALI? The Google event stays on everyone's calendar. Notes and attendance stay in Drive.";

export const isTrackedMeeting = (meeting: Pick<EventMeetingDTO, "googleEventOrigin"> | undefined): boolean =>
  meeting?.googleEventOrigin === "Tracked";

export type TrackedSource = { general?: boolean; organizer?: string | null };

export const trackedEditBlockedMessage = (source?: TrackedSource): string => {
  if (source?.general) return "Time, title and guests come from the DALI General Calendar.";
  const name = source?.organizer?.trim();
  return name
    ? `Time, title and guests come from ${name}'s Google Calendar. Ask ${name} to change them.`
    : "Time, title and guests come from another Google Calendar.";
};

export const TRACKED_SAVES_TO_GOOGLE = "Changes save to Google Calendar.";

export const UNLINKED_SERIES_MESSAGE =
  "This part of the series isn't tracked in DALI yet. Change it in Google Calendar.";
