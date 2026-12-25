import { useState } from "react";
import { Plus } from "lucide-react";
import { FormField } from "~/components/ui/FormField";
import { BoardCardChip } from "~/components/board/BoardCard";

export function InlineAdd({
  chips,
  onAdd,
}: {
  chips: string[];
  onAdd: (title: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-1.5 rounded-os-item px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground touch:min-h-[40px] touch:text-sm"
      >
        <Plus className="size-icon-sm" aria-hidden />
        Add task
      </button>
    );
  }

  async function submit() {
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    const ok = await onAdd(value);
    setBusy(false);
    if (ok) setTitle("");
  }

  return (
    <div data-testid="inline-add" className="os-form flex flex-col gap-2 rounded-os-item bg-popover p-2">
      <FormField
        label="Task title"
        labelHidden
        value={title}
        onChange={setTitle}
        autoFocus
        disabled={busy}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            setOpen(false);
            setTitle("");
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {chips.map((c) => (
          <BoardCardChip key={c}>{c}</BoardCardChip>
        ))}
      </div>
      <div className="text-xs text-muted-foreground">Enter adds the task</div>
    </div>
  );
}
