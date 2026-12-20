import { InitiativeFilter, OutreachSearch } from "~/alumni/components/outreach/OutreachToolbar";
import { DueFilter } from "./DueFilter";
import { DisplayButton } from "./DisplayButton";
import { FilterButton } from "./FilterButton";
import { NewTaskButton } from "./NewTaskButton";
import { SprintPicker } from "./SprintPicker";
import { ViewSwitch } from "./ViewSwitch";
import { useProgress } from "./context";
import { useListMode, useProgressView } from "./hooks";
import { TimelineControls } from "./timeline/TimelineControls";

export function ProgressToolbar() {
  const { view } = useProgressView();
  const { boardKind } = useProgress();
  const outreach = boardKind === "AlumniOutreach";
  const scoped = view !== "timeline";
  const { mode } = useListMode();
  const plan = view === "list" && mode === "plan";
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Progress toolbar">
      <ViewSwitch />
      {scoped && (outreach ? <InitiativeFilter /> : !plan && <SprintPicker />)}
      {scoped && <DueFilter />}
      {!scoped && <TimelineControls />}
      <div className="ml-auto flex items-center gap-2">
        {outreach && <OutreachSearch />}
        {scoped && <FilterButton />}
        {scoped && <DisplayButton />}
        <NewTaskButton />
      </div>
    </div>
  );
}
