import { useState } from "react";
import { TextInput } from "~/components/ui/TextInput";
import { isComposing } from "~/components/ui/composing";

export function NameField({
  label,
  placeholder,
  onSubmit,
  onClose,
}: {
  label: string;
  placeholder: string;
  onSubmit: (title: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    const ok = await onSubmit(value);
    setBusy(false);
    if (ok) setTitle("");
  }

  return (
    <TextInput
      size="sm"
      autoFocus
      aria-label={label}
      placeholder={placeholder}
      value={title}
      readOnly={busy}
      aria-busy={busy || undefined}
      className="min-w-0 flex-1"
      onChange={(e) => setTitle(e.target.value)}
      onBlur={() => {
        if (!title.trim() && !busy) onClose();
      }}
      onKeyDown={(e) => {
        if (isComposing(e)) return;
        if (e.key === "Enter") {
          e.preventDefault();
          void submit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    />
  );
}
