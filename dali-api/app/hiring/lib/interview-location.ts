interface InterviewWhereInput {
  room: { name: string } | null;
  videoUrl: string | null;
  zoomJoinUrl: string | null;
}

// A row can keep a stale videoUrl after moving to a pod (the Meet teardown is
// best-effort), so the room decides whether a link goes out, not the URL.
export function interviewJoinUrl(iv: InterviewWhereInput): string | undefined {
  if (iv.room) return undefined;
  return iv.videoUrl ?? iv.zoomJoinUrl ?? undefined;
}

// The calendar invite appends the join URL itself, so its location is the bare
// place name.
export function interviewPlace(iv: Pick<InterviewWhereInput, "room">): string {
  return iv.room ? `${iv.room.name}, DALI Lab` : "Online";
}

export function interviewLocationVars(iv: InterviewWhereInput): { location: string; meetingUrl: string } {
  return { location: interviewPlace(iv), meetingUrl: interviewJoinUrl(iv) ?? "" };
}
