import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { Pencil, Plus } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { HIRING_NOTE_MAX } from "~/hiring/lib/hiring-note";
import { cn } from "~/lib/cn";
import { TextArea } from "~/components/ui/TextArea";

export function useHiringNote(note: string | null, canEdit: boolean, action?: string) {
  const [editing, setEditing] = useState(false);
  return {
    note: <HiringNote note={note} canEdit={canEdit} action={action} editing={editing} onEditing={setEditing} />,
    addButton: canEdit && !note && !editing && (
      <Button variant="secondary" onClick={() => setEditing(true)}>
        <Plus className="size-icon-sm" aria-hidden />
        Add note
      </Button>
    ),
  };
}

function HiringNote({
  note,
  canEdit,
  action,
  editing,
  onEditing,
}: {
  note: string | null;
  canEdit: boolean;
  /** The route that saves it, when that isn't this page. */
  action?: string;
  editing: boolean;
  onEditing: (editing: boolean) => void;
}) {
  const { panel, panelPad } = useOsChrome();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const [draft, setDraft] = useState(note ?? "");
  const saving = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onEditing(false);
  }, [fetcher.state, fetcher.data]);

  if (editing) {
    return (
      <fetcher.Form method="post" action={action} className={cn(panel, panelPad, "os-form flex flex-col gap-3")}>
        <input type="hidden" name="intent" value="save-hiring-note" />
        <TextArea
          name="note"
          aria-label="Note"
          value={draft}
          maxLength={HIRING_NOTE_MAX}
          rows={3}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add context for anyone reading this application"
        />
        {fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(note ?? "");
              onEditing(false);
            }}
            className={buttonClasses("ghost")}
          >
            Cancel
          </button>
          <Button type="submit" pending={saving}>
            Save
          </Button>
        </div>
      </fetcher.Form>
    );
  }

  if (!note) return null;

  return (
    <section aria-label="Note" className={cn(panel, panelPad, "flex items-start gap-3")}>
      <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm text-foreground">{note}</p>
      {canEdit && (
        <IconButton
          label="Edit note"
          icon={Pencil}
          onClick={() => {
            setDraft(note);
            onEditing(true);
          }}
        />
      )}
    </section>
  );
}
