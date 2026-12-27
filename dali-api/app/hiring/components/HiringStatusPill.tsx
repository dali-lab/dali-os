import { Pill } from "~/components/ui/Pill";
import { HIRING_STATUS } from "~/hiring/lib/portal-cycle-card";

/** The applicant-facing summary of one domain's outcome. */
export function HiringStatusPill({ status }: { status: string }) {
  const { label, dot } = HIRING_STATUS[status] ?? { label: status, dot: "unset" as const };
  return <Pill dot={dot}>{label}</Pill>;
}
