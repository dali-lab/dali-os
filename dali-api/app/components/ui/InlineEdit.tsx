import { useEffect, useRef, useState } from "react";
import { TextInput } from "./TextInput";

/** A bare text field that saves on Enter or blur and puts the old value back on Escape. */
export function InlineEdit({
  value,
  onSave,
  onCancel,
  ariaLabel,
  placeholder,
  className,
  maxLength,
  autoFocus,
  selectOnFocus,
  allowEmpty = false,
  fit = false,
  disabled,
}: {
  value: string;
  onSave: (value: string) => void;
  onCancel?: () => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  maxLength?: number;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  /** Save an empty value instead of reverting to the old one. */
  allowEmpty?: boolean;
  /** Size the field to its text. */
  fit?: boolean;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const settled = useRef(false);
  useEffect(() => setDraft(value), [value]);

  const commit = () => {
    const next = draft.trim();
    if (next === value || (!next && !allowEmpty)) setDraft(value);
    else onSave(next);
  };

  return (
    <TextInput
      variant="bare"
      aria-label={ariaLabel}
      value={draft}
      placeholder={placeholder}
      maxLength={maxLength}
      autoFocus={autoFocus}
      disabled={disabled}
      chars={fit ? Math.max(draft.length, 8) : undefined}
      className={className}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => {
        settled.current = false;
        if (selectOnFocus) e.currentTarget.select();
      }}
      onBlur={() => {
        if (settled.current) return;
        settled.current = true;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (!settled.current) {
            settled.current = true;
            commit();
          }
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          settled.current = true;
          setDraft(value);
          onCancel?.();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
