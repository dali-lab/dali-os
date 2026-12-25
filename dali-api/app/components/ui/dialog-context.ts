import { createContext } from "react";
import type { ConfirmOptions, DialogApi } from "./dialog";

export const DialogContext = createContext<DialogApi | null>(null);

/** What every form asks before it drops typed work. */
export const DISCARD_CHANGES: ConfirmOptions = {
  title: "Discard changes?",
  description: "Your changes haven't been saved.",
  confirmLabel: "Discard",
  cancelLabel: "Keep editing",
  tone: "destructive",
};
