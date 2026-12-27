import { useState } from "react";
import { flagCodec, usePersistedState } from "~/hooks/usePersistedState";

export const NOTEBOOK_RAIL_COLLAPSED_KEY = "dali:notebook-rail:collapsed";

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

export function useRailCollapsed() {
  const [collapsed, setCollapsed] = usePersistedState(NOTEBOOK_RAIL_COLLAPSED_KEY, false, isBoolean, flagCodec);
  return { collapsed, setCollapsed };
}

export type NotebookRailState = {
  collapsed: boolean;
  /** True once the person has opened the rail from its button, so the card
   *  slides in then instead of playing that on every page load. */
  sliding: boolean;
  expand: () => void;
  collapse: () => void;
};

/** One rail state for the page: the rail and the button that opens it, which
 *  now lives above the note's title, must agree on it. */
export function useNotebookRailState(): NotebookRailState {
  const { collapsed, setCollapsed } = useRailCollapsed();
  const [sliding, setSliding] = useState(false);
  return {
    collapsed,
    sliding,
    expand: () => {
      setSliding(true);
      setCollapsed(false);
    },
    collapse: () => {
      setSliding(false);
      setCollapsed(true);
    },
  };
}
