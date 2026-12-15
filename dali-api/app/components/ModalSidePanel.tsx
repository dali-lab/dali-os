import { createContext, useContext } from "react";

/** A modal that can grow a side pane instead of stacking another dialog.
 *  The host provides the pane element; content inside reports how to dismiss
 *  what it put there, so the host can close the pane (Escape, backdrop) and
 *  animate its width from whether a dismisser is registered. */
export type ModalSidePanel = {
  /** Where pane content portals into; null until the host mounted it. */
  el: HTMLElement | null;
  /** Report the open pane's dismisser, or null once it closes. */
  setDismiss: (dismiss: (() => void) | null) => void;
};

export const ModalSidePanelContext = createContext<ModalSidePanel | null>(null);

export function useModalSidePanel(): ModalSidePanel | null {
  return useContext(ModalSidePanelContext);
}
