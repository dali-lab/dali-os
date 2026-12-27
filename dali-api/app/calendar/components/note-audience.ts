import type { NotebookWho } from "~/components/notebooks/notebook-picker";
import type { MeetingNoteState, NoteSpace } from "~/calendar/components/meeting-note";

export type NoteAudienceInput = {
  /** Everyone invited by name or through a group, the organizer included. */
  peopleCount: number;
  guestCount: number;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const EXISTING_WHO: Record<NotebookWho, string> = {
  lab: "Everyone in the lab can open them.",
  project: "The project team can open them.",
  core: "Core can open them.",
  invited: "Only the people it is shared with and the people invited can open them.",
};

function spaceSentence(space: NoteSpace, input: NoteAudienceInput, audience: "invitees" | "lab"): string {
  if (space.core) return "Core can open them.";
  if (space.workspaceType === "Project") {
    const guests = input.guestCount > 0 ? ` and ${plural(input.guestCount, "guest", "guests")}` : "";
    return `The ${space.label} team${guests} can open them.`;
  }
  if (audience === "lab") return "Everyone in the lab can open them.";
  const total = input.peopleCount + input.guestCount;
  if (total === 0) return "Only the people invited can open them.";
  return total === 1 ? "Only 1 person can open them." : `Only these ${total} people can open them.`;
}

/** Who can open a meeting's notes, in a sentence. Null until a notebook is chosen. */
export function noteAudienceSentence(state: MeetingNoteState, input: NoteAudienceInput): string | null {
  const place = state.place;
  if (!place) return null;
  if (place.kind === "existing") {
    const who = place.notebook.who;
    return who ? EXISTING_WHO[who] : "People who can open that notebook can open them.";
  }
  return spaceSentence(place.space, input, state.audience ?? "invitees");
}

/** Whether faces of the invited people belong beside the sentence: not when everyone in the lab can open the notes. */
export function noteAudienceShowsFaces(state: MeetingNoteState): boolean {
  const place = state.place;
  if (!place) return false;
  if (place.kind === "existing") return place.notebook.who !== "lab";
  const labWide = place.space.workspaceType === "Lab" && !place.space.core && state.audience === "lab";
  return !labWide;
}

/** A filed path as the create block shows it: the project's own name leads, and levels are joined with ›. */
export function displayPath(path: string): string {
  return path.replace(/^Projects ▸ /, "").split(" ▸ ").join(" › ");
}

/** Where the notes are saved, for the line under the audience. */
export function noteSavedIn(state: MeetingNoteState): string | null {
  const place = state.place;
  if (!place) return null;
  if (place.kind === "existing") return displayPath(place.notebook.path);
  return displayPath(place.folder?.path ?? state.newPath ?? place.space.label);
}

/** The distinct people invited, organizer first. */
export function invitedPersonIds(organizerId: string | undefined, attendeeIds: string[]): string[] {
  return [...new Set([...(organizerId ? [organizerId] : []), ...attendeeIds])];
}
