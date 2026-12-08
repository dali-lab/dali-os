import { ownsGoogleEvent } from "~/calendar/lib/meeting-occurrences";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";

export async function cancelsInGoogle(
  meeting: { id: string; googleEventOrigin: "Created" | "Tracked" | null; externalEventId: string | null },
  viewerId: string,
  stopTracking: boolean,
): Promise<boolean> {
  if (stopTracking || ownsGoogleEvent(meeting)) return false;
  return (await trackedEditAccess(meeting.id, viewerId)).editable;
}
