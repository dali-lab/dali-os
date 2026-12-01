import { DisplayButton } from "./DisplayButton";
import { FilterButton } from "./FilterButton";
import { NewTaskButton } from "./NewTaskButton";
import { SprintPicker } from "./SprintPicker";
import { ViewSwitch } from "./ViewSwitch";
import { useProgressView } from "./hooks";

export function ProgressToolbar() {
  const { view } = useProgressView();
  const scoped = view !== "timeline";
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Progress toolbar">
      <ViewSwitch />
      {scoped && <SprintPicker />}
      <div className="ml-auto flex items-center gap-2">
        {scoped && <FilterButton />}
        {scoped && <DisplayButton />}
        <NewTaskButton />
      </div>
    </div>
  );
}
