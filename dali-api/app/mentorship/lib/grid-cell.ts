import type { Vibe } from "./vibe";

export type UnfilledCell = {
  state: "submitted" | "missing" | "future";
  vibe: Vibe | null;
  due: boolean;
};

export function isUnfilled(cell: UnfilledCell): boolean {
  if (!cell.due) return false;
  return cell.state === "missing" || (cell.state === "submitted" && cell.vibe == null);
}
