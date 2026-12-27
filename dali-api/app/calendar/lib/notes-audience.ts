export type NotesWho = "lab" | "project" | "core" | "invited";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function notesAudienceSentence(input: {
  who: NotesWho;
  projectName?: string | null;
  guests: number;
  people: number;
}): string {
  const { who, projectName, guests, people } = input;
  const withGuests = guests > 0 ? ` and ${plural(guests, "guest", "guests")}` : "";
  if (who === "lab") return "Everyone in the lab can open them.";
  if (who === "core") return `Core${withGuests} can open them.`;
  if (who === "project") return `The ${projectName || "project"} team${withGuests} can open them.`;
  if (people <= 1) return "Only 1 person can open them.";
  return `Only these ${people} people can open them.`;
}

export function notesStayLine(count: number, path: string): string {
  const pages = count === 1 ? "The page of notes stays" : `The ${count} pages of notes stay`;
  return `${pages} in ${path}, open to the same people.`;
}

export function guestChangeBody(input: {
  added: string[];
  removed: string[];
  meetingTitle: string;
  everyWeek: boolean;
}): string {
  const { added, removed, meetingTitle, everyWeek } = input;
  const where = everyWeek ? `every week of ${meetingTitle}` : meetingTitle;
  if (added.length > 0 && removed.length > 0) {
    return `Adds ${joinNames(added)} and removes ${joinNames(removed)} from ${where}.`;
  }
  if (added.length > 0) return `Adds ${joinNames(added)} to ${where}.`;
  return `Removes ${joinNames(removed)} from ${where}.`;
}

export function guestChangeNotesLine(added: string[], removed: string[]): string {
  const gain = `${joinNames(added)} can open the notes, earlier pages included.`;
  if (added.length > 0 && removed.length > 0) {
    return `${gain} ${joinNames(removed)} can't open them through this meeting any more.`;
  }
  if (added.length > 0) return gain;
  return `${joinNames(removed)} can't open the notes through this meeting any more.`;
}

export const RESCHEDULE_NOTES_LINE = "Notes stay with this meeting. Nothing moves.";

export function guestChanges(before: string[], after: string[]): { added: string[]; removed: string[] } {
  const was = new Set(before);
  const is = new Set(after);
  return { added: after.filter((id) => !was.has(id)), removed: before.filter((id) => !is.has(id)) };
}
