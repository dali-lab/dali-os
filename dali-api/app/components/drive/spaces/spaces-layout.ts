import { createContext, useContext } from "react";
import type { SpaceKind } from "~/drive/lib/space-ui";

/** Set by the Drive page when the spaces layout is on; the item list then shows Owner and Who can see it. */
export const SpacesLayoutContext = createContext(false);

export function useSpacesLayout(): boolean {
  return useContext(SpacesLayoutContext);
}

/** The kind of space a Drive scope id lists. */
export function spaceKindForScope(scopeId: string): SpaceKind {
  if (scopeId === "mine") return "mine";
  if (scopeId === "core") return "core";
  if (scopeId === "projects" || scopeId === "projects-all") return "project";
  if (scopeId === "education") return "course";
  return "lab";
}
