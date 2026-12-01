import { DueFilter } from "./DueFilter";
import { DisplayButton } from "./DisplayButton";
import { FilterButton } from "./FilterButton";
import { NewTaskButton } from "./NewTaskButton";
import { SprintPicker } from "./SprintPicker";
import { ViewSwitch } from "./ViewSwitch";
import { useProgressView } from "./hooks";
import { TimelineControls } from "./timeline/TimelineControls";

export function ProgressToolbar() {
  const { view } = useProgressView();
  const scoped = view !== "timeline";
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Progress toolbar">
      <ViewSwitch />
      {scoped && <SprintPicker />}
      {scoped && <DueFilter />}
      {!scoped && <TimelineControls />}
      <div className="ml-auto flex items-center gap-2">
        {scoped && <FilterButton />}
        {scoped && <DisplayButton />}
        <NewTaskButton />
      </div>
    </div>
  );
}
