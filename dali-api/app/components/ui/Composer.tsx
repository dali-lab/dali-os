import { forwardRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "~/lib/cn";
import { TextArea } from "./TextArea";

/** An autosizing message box: Enter sends, Shift+Enter adds a line. `submitKey="mod-enter"` sends on Cmd or Ctrl+Enter instead. */
export const Composer = forwardRef<
  HTMLTextAreaElement,
  {
    value: string;
    onChange: (value: string) => void;
    onSubmit: (value: string) => void;
    ariaLabel: string;
    placeholder?: string;
    disabled?: boolean;
    submitting?: boolean;
    maxRows?: number;
    maxLength?: number;
    autoFocus?: boolean;
    submitKey?: "enter" | "mod-enter";
    trailing?: ReactNode;
    className?: string;
    textareaClassName?: string;
  }
>(function Composer(
  { value, onChange, onSubmit, ariaLabel, placeholder, disabled, submitting, maxRows = 8, maxLength, autoFocus, submitKey = "enter", trailing, className, textareaClassName },
  ref,
) {
  const submit = () => {
    if (disabled || submitting || !value.trim()) return;
    onSubmit(value);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
    const send = submitKey === "mod-enter" ? e.metaKey || e.ctrlKey : !e.shiftKey;
    if (!send) return;
    e.preventDefault();
    submit();
  };

  return (
    <div
      className={cn(
        "flex items-end gap-2.5 rounded-os-card border py-2.5 pl-4 pr-2.5 transition-colors",
        disabled ? "border-os-well bg-os-card" : "border-os-container bg-os-bg focus-within:border-os-accent",
        className,
      )}
    >
      <TextArea
        ref={ref}
        variant="bare"
        autosize
        rows={1}
        maxRows={maxRows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        maxLength={maxLength}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        placeholder={placeholder}
        className={cn("my-[5px] flex-1 text-sm text-foreground", textareaClassName)}
      />
      {trailing}
    </div>
  );
});
