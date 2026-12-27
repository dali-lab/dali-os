import { formatDateTime } from "~/lib/display";

export type MeetingStripSource = {
  startIso: string;
  location: string | null;
  roomNames: string[];
};

export function meetingTimeLabel(startIso: string): string {
  return formatDateTime(startIso);
}

export function meetingPlaceLabel({ location, roomNames }: Pick<MeetingStripSource, "location" | "roomNames">): string | null {
  if (roomNames.length > 0) return roomNames.join(", ");
  return location?.trim() || null;
}

export function meetingSubtitle({
  startIso,
  place,
  recordedMinutes,
}: {
  startIso: string;
  place: string | null;
  recordedMinutes: number | null;
}): string {
  const tail = recordedMinutes !== null ? `Recorded ${recordedMinutes} min` : place;
  return [meetingTimeLabel(startIso), tail].filter(Boolean).join(" · ");
}
