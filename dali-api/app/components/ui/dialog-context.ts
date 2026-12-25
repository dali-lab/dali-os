import { createContext } from "react";
import type { ChooseOptions, ConfirmOptions, DialogApi } from "./dialog";

export const DialogContext = createContext<DialogApi | null>(null);

/** What every form asks before it drops typed work. */
export const DISCARD_CHANGES: ConfirmOptions = {
  title: "Discard changes?",
  description: "Your changes haven't been saved.",
  confirmLabel: "Discard",
  cancelLabel: "Keep editing",
  tone: "destructive",
};

/** What leaving a page with an unsaved save bar asks. `changed` names the fields. */
export function leaveDialog(changed: readonly string[]): ChooseOptions<"leave" | "save"> {
  const [only] = changed;
  const start =
    changed.length === 0
      ? "You have unsaved changes."
      : changed.length === 1
        ? `You changed “${only}”.`
        : `You changed ${changed.length} settings.`;
  return {
    title: "Save your changes?",
    description: `${start} If you leave without saving, those changes are lost.`,
    cancelLabel: "Keep editing",
    actions: [
      { value: "leave", label: "Leave without saving", variant: "secondary", tone: "danger" },
      { value: "save", label: "Save and leave" },
    ],
  };
}
