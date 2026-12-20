import { MultiSelect } from "~/components/ui/floating";
import { DependencyLinks, type DependencyLink } from "~/projects/components/DependencyLinks";
import { PANEL_VALUE, PanelRow } from "./fields";

/** "Blocked by" (editable) and "Blocks" rows for an epic or story panel. */
export function DependencyRows({
  candidates,
  dependsOn,
  blocks,
  disabled,
  onChange,
  onOpen,
}: {
  candidates: DependencyLink[];
  dependsOn: string[];
  blocks: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
  onOpen: (id: string) => void;
}) {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const pick = (ids: string[]) => ids.flatMap((i) => (byId.has(i) ? [byId.get(i)!] : []));
  const blocking = pick(blocks);
  const blockedBy = pick(dependsOn);
  return (
    <>
      <PanelRow label="Blocked by">
        <div className="flex min-w-0 flex-col gap-1.5">
          <MultiSelect
            ariaLabel="Blocked by"
            values={dependsOn}
            options={candidates.map((c) => ({ value: c.id, label: c.label }))}
            disabled={disabled}
            placeholder="None"
            chips={false}
            buttonClassName={PANEL_VALUE}
            onChange={onChange}
          />
          {blockedBy.length > 0 && <DependencyLinks items={blockedBy} onSelect={onOpen} />}
        </div>
      </PanelRow>
      {blocking.length > 0 && (
        <PanelRow label="Blocks">
          <DependencyLinks items={blocking} onSelect={onOpen} />
        </PanelRow>
      )}
    </>
  );
}
