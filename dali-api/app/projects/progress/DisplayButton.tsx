import { SlidersHorizontal } from "lucide-react";
import { Popover, Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { Toggle } from "~/components/ui/Toggle";
import { useProgress } from "./context";
import { useDisplayPrefs, useListMode, useProgressView } from "./hooks";
import { displayControls, toggleLabel } from "./toolbar-options";
import { LIST_MODE_LABELS, type GroupBy, type ListMode } from "./state";

export function DisplayButton() {
  const { boardKind } = useProgress();
  const { view } = useProgressView();
  const { prefs, setPrefs, setGroup } = useDisplayPrefs();
  const { mode, modes, setMode } = useListMode();
  const controls = displayControls(boardKind, view, { epicFlag: modes.includes("plan"), mode });
  if (!controls) return null;
  const planActive = view === "list" && mode === "plan";

  return (
    <Popover
      ariaLabel="Display"
      trigger={
        <Button variant="secondary" size="sm">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
          {planActive ? `Display · ${LIST_MODE_LABELS.plan}` : "Display"}
        </Button>
      }
    >
      <div className="flex w-64 flex-col gap-3 p-1">
        {controls.listModes.length > 0 && (
          <div className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            List
            <Segmented<ListMode>
              ariaLabel="List mode"
              value={mode}
              options={controls.listModes}
              onChange={setMode}
              fullWidth
            />
          </div>
        )}
        {controls.groupBy.length > 0 && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Group by
            <Select<GroupBy>
              ariaLabel="Group by"
              value={prefs.group}
              options={controls.groupBy}
              onChange={setGroup}
            />
          </label>
        )}
        {controls.cardFields.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Card fields</legend>
            {controls.cardFields.map((f) => (
              <Toggle
                key={f.key}
                tone="os"
                label={f.label}
                checked={prefs.cardFields[f.key]}
                onChange={(e) => setPrefs({ cardFields: { ...prefs.cardFields, [f.key]: e.target.checked } })}
              />
            ))}
          </fieldset>
        )}
        {controls.columns.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Columns</legend>
            {controls.columns.map((c) => (
              <Toggle
                key={c.key}
                tone="os"
                label={c.label}
                checked={prefs.columns[c.key] ?? true}
                onChange={(e) => setPrefs({ columns: { ...prefs.columns, [c.key]: e.target.checked } })}
              />
            ))}
          </fieldset>
        )}
        {controls.toggles.map((key) => (
          <Toggle
            key={key}
            tone="os"
            label={toggleLabel(boardKind, key)}
            checked={prefs[key]}
            onChange={(e) => setPrefs({ [key]: e.target.checked })}
          />
        ))}
      </div>
    </Popover>
  );
}
