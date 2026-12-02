import { Segmented } from "~/components/ui/Segmented";
import { useProgressView } from "./hooks";
import { VIEW_LABELS } from "./toolbar-options";

export function ViewSwitch() {
  const { view, views, setView } = useProgressView();
  return (
    <Segmented
      ariaLabel="Progress view"
      value={view}
      onChange={setView}
      options={views.map((v) => ({ value: v, label: VIEW_LABELS[v] }))}
    />
  );
}
