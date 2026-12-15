import { useLoaderData, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/core.level-up";
import { coreHandle } from "~/core/coreNav";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { loadSlotBoard, slotBoardAction } from "~/projects/lib/slot-board-page.server";
import { StaffingBoardPage } from "~/projects/components/StaffingBoardPage";
import { useLevelUpTable } from "~/projects/components/LevelUpActions";
import { enrichLevelUpRows, levelUpMemberIntent } from "~/projects/lib/level-up-board.server";
import { redirectOldBoardIfFlagged } from "~/projects/lib/term-forms-ui.server";

export type { TargetPromotion } from "~/projects/lib/level-up-targets.server";

const SLOT = "level-up" as const;

export const handle = coreHandle(SLOT);

export const meta: Route.MetaFunction = () => [{ title: "Level Up · DALI OS" }];

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["term"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const moved = await redirectOldBoardIfFlagged(request, SLOT);
  if (moved) return moved;
  return loadSlotBoard(request, SLOT, {
    enrichRows: (rows, { cycleIds, binding }) => enrichLevelUpRows(rows, { cycleIds, binding }),
  });
}

export async function action({ request }: Route.ActionArgs) {
  return slotBoardAction(request, SLOT, { extraIntent: levelUpMemberIntent });
}

export default function LevelUpDatabase() {
  const data = useLoaderData<typeof loader>();
  const { tableProps, dialog } = useLevelUpTable(data.gate === "ok" && data.canManage, false);
  return (
    <StaffingBoardPage data={data} slot={SLOT} label="Level Up" emptyLabel="Level Up" tableProps={tableProps}>
      {dialog}
    </StaffingBoardPage>
  );
}
