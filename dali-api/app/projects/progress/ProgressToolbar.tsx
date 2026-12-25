import { InitiativeFilter, OutreachSearch } from "~/alumni/components/outreach/OutreachToolbar";
import { DueFilter } from "./DueFilter";
import { DisplayButton } from "./DisplayButton";
import { FilterButton } from "./FilterButton";
import { NewTaskButton } from "./NewTaskButton";
import { SprintPicker } from "./SprintPicker";
import { LayoutSwitch, SideSwitch, ViewSwitch } from "./ViewSwitch";
import { useProgress } from "./context";
import { useProgressView } from "./hooks";
import { TimelineControls } from "./timeline/TimelineControls";

export function ProgressToolbar() {
  const { view, side, unified } = useProgressView();
  const { boardKind } = useProgress();
  const outreach = boardKind === "AlumniOutreach";
  const tasks = unified ? side === "tasks" : view !== "timeline";
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Progress toolbar">
      <ViewSwitch />
      <SideSwitch />
      {tasks && (outreach ? <InitiativeFilter /> : <SprintPicker />)}
      {tasks && <DueFilter />}
      {!tasks && <TimelineControls />}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <LayoutSwitch />
        {outreach && <OutreachSearch />}
        {(unified || tasks) && <FilterButton />}
        {(unified || tasks) && <DisplayButton />}
        <NewTaskButton />
      </div>
    </div>
  );
}
