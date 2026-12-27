import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { DocEditor } from "~/components/doc";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";

export const NOTES_SAVE_DELAY_MS = 700;

export const REMOVE_NOTES_CONFIRM = {
  title: "Remove these notes?",
  description: "What's written here is deleted. You can't undo this.",
  confirmLabel: "Remove",
  tone: "destructive" as const,
};

export const NOTES_EDITOR_CLASS =
  "min-w-0 flex-1 rounded-os-item border border-border bg-os-field py-1 [&_.bn-editor]:!min-h-[2.75rem] [&_.bn-editor]:!px-2.5 [&_.bn-editor]:!text-sm [&_.bn-editor]:!leading-relaxed";

export function ItemNotes({
  initial,
  onSave,
  onClose,
}: {
  initial: unknown[];
  onSave: (blocks: unknown[] | null) => void;
  onClose: () => void;
}) {
  const dialog = useDialog();
  const hasSaved = useRef(initial.length > 0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<unknown[]>([]);
  const save = useRef(onSave);
  save.current = onSave;
  const cancelPending = () => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
  };
  useEffect(
    () => () => {
      if (!pending.current) return;
      cancelPending();
      save.current(latest.current);
    },
    [],
  );

  function change(blocks: unknown[]) {
    cancelPending();
    latest.current = blocks;
    pending.current = setTimeout(() => {
      pending.current = null;
      hasSaved.current = true;
      onSave(blocks);
    }, NOTES_SAVE_DELAY_MS);
  }

  async function remove() {
    const hasNotes = hasSaved.current || pending.current !== null;
    if (hasNotes && !(await dialog.confirm(REMOVE_NOTES_CONFIRM))) return;
    cancelPending();
    if (hasSaved.current) onSave(null);
    hasSaved.current = false;
    onClose();
  }

  return (
    <div className="mt-1.5 flex items-start gap-1 motion-safe:animate-[os-enter-rise_220ms_cubic-bezier(0.23,1,0.32,1)_both]">
      <DocEditor
        features="notes"
        density="compact"
        initialContent={initial.length > 0 ? initial : undefined}
        onChange={change}
        placeholder="Notes. Paste a link or drop in an image."
        className={NOTES_EDITOR_CLASS}
      />
      <IconButton label="Remove notes" icon={X} onClick={remove} />
    </div>
  );
}
