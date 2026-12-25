import { BoardCardChip } from "~/components/board/BoardCard";
import { attentionChip, type AttentionTask, type TaskReason } from "~/projects/lib/attention";

export function AttentionChip({
  reason,
  task,
  nowMs,
}: {
  reason: TaskReason;
  task: Pick<AttentionTask, "activityAt" | "attentionAckAt" | "carryCount">;
  nowMs: number;
}) {
  return (
    <BoardCardChip dot="waiting" title="Needs a look">
      {attentionChip(reason, task, nowMs)}
    </BoardCardChip>
  );
}
