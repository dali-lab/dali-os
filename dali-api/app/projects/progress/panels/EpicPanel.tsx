import { useProgress } from "../context";
import type { EpicPanelProps } from "./props";

export function EpicPanel({ id }: EpicPanelProps) {
  const { options } = useProgress();
  const epic = options.epics.find((e) => e.id === id);
  return <p className="text-sm text-muted-foreground">{epic ? epic.title : "This epic is not on this board."}</p>;
}
