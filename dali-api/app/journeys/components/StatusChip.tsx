import { Pill } from "~/components/ui/Pill";
import type { ModuleStatus } from "~/journeys/lib/types";

const STATUS = {
  completed: { label: "Completed", dot: "success" },
  locked: { label: "Locked", dot: "neutral" },
} as const;

/** Ready-to-start is the default state, so it gets no pill. */
export function StatusChip({ status }: { status: ModuleStatus }) {
  if (status === "available") return null;
  const { label, dot } = STATUS[status];
  return <Pill dot={dot}>{label}</Pill>;
}
