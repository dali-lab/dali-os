import { formatDateShort } from "~/lib/display";

export type KeepHereInput = {
  meetingTitle: string | null;
  notebookTitle: string;
  occurrenceStart: string | null;
};

export function keepHereCopy({ meetingTitle, notebookTitle, occurrenceStart }: KeepHereInput) {
  const meeting = meetingTitle?.trim() || "this meeting";
  return {
    moved: occurrenceStart ? `Moved ${formatDateShort(occurrenceStart)} to ${notebookTitle}.` : `Moved to ${notebookTitle}.`,
    title: `Keep future notes from ${meeting} here?`,
    body: `People invited to ${meeting} keep access. People who can open ${notebookTitle} can open the new pages too.`,
  };
}

export function KeepHereMessage(input: KeepHereInput) {
  const copy = keepHereCopy(input);
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{copy.moved}</p>
      <p className="font-medium text-foreground">{copy.title}</p>
      <p className="text-xs text-muted-foreground">{copy.body}</p>
    </div>
  );
}
