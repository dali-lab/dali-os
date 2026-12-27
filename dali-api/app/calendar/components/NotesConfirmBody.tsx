import { FileText } from "lucide-react";
import type { useDialog } from "~/components/ui/dialog";
import {
  guestChangeBody,
  guestChangeNotesLine,
  RESCHEDULE_NOTES_LINE,
} from "~/calendar/lib/notes-audience";

export function NotesConfirmBody({ body, notes }: { body?: string | null; notes: string[] }) {
  return (
    <div className="flex flex-col gap-3">
      {body && <p>{body}</p>}
      <div className="flex items-start gap-2 rounded-os-item bg-popover px-3 py-2.5 text-sm text-foreground border border-border">
        <FileText className="mt-0.5 size-icon shrink-0 text-muted-foreground" aria-hidden />
        <p>{notes.join(" ")}</p>
      </div>
    </div>
  );
}

export function confirmGuestChange(
  dialog: ReturnType<typeof useDialog>,
  input: {
    added: string[];
    removed: string[];
    meetingTitle: string;
    everyWeek: boolean;
    rescheduled?: boolean;
  },
): Promise<boolean> {
  return dialog.confirm({
    title: "Save guest changes?",
    description: (
      <NotesConfirmBody
        body={guestChangeBody(input)}
        notes={[guestChangeNotesLine(input.added, input.removed), ...(input.rescheduled ? [RESCHEDULE_NOTES_LINE] : [])]}
      />
    ),
    confirmLabel: "Save",
    cancelLabel: "Keep guests",
  });
}
