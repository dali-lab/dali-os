import { useEffect, useRef, useState } from "react";
import { TextInput } from "./TextInput";

/** A text field that looks like text (`bare`, or `quiet` to show a border on hover and focus) that saves on Enter or blur and puts the old value back on Escape. */
export function InlineEdit({
  id,
  variant = "bare",
  value,
  onSave,
  onCancel,
  onSettled,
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
  id?: string;
  variant?: "bare" | "quiet";
  value: string;
  onSave: (value: string) => void;
  onCancel?: () => void;
  /** The field lost focus, after a save or a cancel. */
  onSettled?: () => void;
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
      id={id}
      variant={variant}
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
        if (!settled.current) {
          settled.current = true;
          commit();
        }
        onSettled?.();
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
