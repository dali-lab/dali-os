import { SlidersHorizontal } from "lucide-react";
import { Popover, Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Toggle } from "~/components/ui/Toggle";
import { useProgress } from "./context";
import { useDisplayPrefs, useProgressView } from "./hooks";
import { displayControls, toggleLabel } from "./toolbar-options";
import type { GroupBy } from "./state";

export function DisplayButton() {
  const { boardKind } = useProgress();
  const { view, unified } = useProgressView();
  const { prefs, setPrefs, setGroup } = useDisplayPrefs();
  const controls = displayControls(boardKind, view, { unified });
  if (!controls) return null;

  return (
    <Popover
      ariaLabel="Display"
      trigger={
        <Button variant="secondary" size="sm">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
          Display
        </Button>
      }
    >
      <div className="flex w-64 flex-col gap-3 p-1">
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
        {controls.planColumns.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Columns</legend>
            {controls.planColumns.map((c) => (
              <Toggle
                key={c.key}
                tone="os"
                label={c.label}
                checked={prefs.planColumns[c.key]}
                onChange={(e) => setPrefs({ planColumns: { ...prefs.planColumns, [c.key]: e.target.checked } })}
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
