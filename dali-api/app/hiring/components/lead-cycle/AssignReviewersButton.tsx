import { useState } from "react";
import { Button } from "~/components/ui/Button";
import { Tooltip } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { canAssignReviewersIn } from "~/hiring/lib/domain-windows";
import { sendJson } from "~/hiring/lib/lead-cycle-fetch";

export function AssignReviewersButton({
  cycleId,
  cycleStatus,
  domains,
  hasRubric,
  hasReviewers,
  onAssigned,
}: {
  cycleId: string;
  cycleStatus: string;
  domains: { id: string; name: string }[];
  hasRubric: boolean;
  hasReviewers: boolean;
  onAssigned: () => void;
}) {
  const toast = useToast();
  const [assigning, setAssigning] = useState(false);

  if (!canAssignReviewersIn(cycleStatus)) return null;

  async function assign() {
    setAssigning(true);
    let assigned = 0;
    const problems: string[] = [];
    for (const d of domains) {
      const sent = await sendJson<{ assigned: number }>(
        `/api/hiring/cycles/${cycleId}/domains/${d.id}/auto-assign`,
        "Couldn't assign reviewers. Try again.",
      );
      if (sent.ok) assigned += sent.body.assigned;
      else problems.push(`${d.name}: ${sent.error}`);
    }
    setAssigning(false);
    const done = `${assigned} ${assigned === 1 ? "review" : "reviews"} assigned.`;
    if (problems.length > 0) toast.error([...(assigned > 0 ? [done] : []), ...problems].join(" "));
    else if (assigned > 0) toast.success(done);
    else toast.info("No new reviews to assign.");
    if (assigned > 0) onAssigned();
  }

  const disabledReason =
    domains.length === 0
      ? "Add domains to this cycle first."
      : !hasRubric
        ? "Set the general application rubric first."
        : !hasReviewers && "Add reviewers first.";

  return (
    <Tooltip
      content={
        cycleStatus === "Open" && !disabledReason
          ? "Applications are still coming in. Run this again after the close to cover new ones."
          : null
      }
      variant="rich"
    >
      <span>
        <Button variant="secondary" size="sm" pending={assigning} disabledReason={disabledReason} onClick={() => void assign()}>
          Assign reviewers
        </Button>
      </span>
    </Tooltip>
  );
}
