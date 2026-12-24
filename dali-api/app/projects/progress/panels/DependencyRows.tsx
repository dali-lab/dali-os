import { Plus, X } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { MultiSelect } from "~/components/ui/floating";
import { DependencyLinks, type DependencyLink } from "~/projects/components/DependencyLinks";
import { cn } from "~/lib/cn";
import { isOpenStatus } from "~/projects/lib/blocked";
import { PANEL_VALUE, PanelRow } from "./fields";

type Tone = "epic" | "story";

const SWATCH: Record<Tone, string> = {
  epic: "bg-[var(--os-epic-fill)]",
  story: "bg-[var(--os-story-fill)]",
};

function DependencyChip({
  item,
  tone,
  onOpen,
  onRemove,
}: {
  item: DependencyLink;
  tone: Tone;
  onOpen: (id: string) => void;
  onRemove?: () => void;
}) {
  return (
    <li className="inline-flex min-w-0 max-w-[240px] items-center rounded-md border border-os-container text-xs text-foreground">
      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pl-2 pr-2 transition-colors hover:bg-os-container"
      >
        <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-[2px]", SWATCH[tone], !isOpenStatus(item.status) && "opacity-50")} />
        <span className="truncate">{item.label}</span>
      </button>
      {onRemove && (
        <IconButton
          label={`Remove ${item.label}`}
          icon={X}
          onClick={onRemove}
          className="-ml-1 mr-0.5 p-0.5"
          iconClassName="h-3 w-3"
        />
      )}
    </li>
  );
}

function DependsOnRow({
  tone,
  candidates,
  dependsOn,
  items,
  blocking,
  disabled,
  onChange,
  onOpen,
}: {
  tone: Tone;
  candidates: DependencyLink[];
  dependsOn: string[];
  items: DependencyLink[];
  blocking: DependencyLink[];
  disabled: boolean;
  onChange: (next: string[]) => void;
  onOpen: (id: string) => void;
}) {
  return (
    <>
      <PanelRow label="Depends on">
        <ul className="flex min-w-0 flex-wrap items-center gap-1.5 py-1" aria-label="Depends on">
          {items.map((item) => (
            <DependencyChip
              key={item.id}
              item={item}
              tone={tone}
              onOpen={onOpen}
              onRemove={disabled ? undefined : () => onChange(dependsOn.filter((id) => id !== item.id))}
            />
          ))}
          {items.length === 0 && disabled && <li className="text-sm text-os-grey">None</li>}
          {!disabled && (
            <li>
              <MultiSelect
                ariaLabel={tone === "epic" ? "Add an epic this depends on" : "Add a story this depends on"}
                values={dependsOn}
                options={candidates.map((c) => ({ value: c.id, label: c.label }))}
                chips={false}
                buttonClassName="h-6 rounded-md px-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground" bare
                renderTrigger={() => (
                  <span className="inline-flex items-center gap-1">
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    Add
                  </span>
                )}
                onChange={onChange}
              />
            </li>
          )}
        </ul>
      </PanelRow>
      {blocking.length > 0 && (
        <PanelRow label="Blocks">
          <ul className="flex min-w-0 flex-wrap items-center gap-1.5 py-1" aria-label="Blocks">
            {blocking.map((item) => (
              <DependencyChip key={item.id} item={item} tone={tone} onOpen={onOpen} />
            ))}
          </ul>
        </PanelRow>
      )}
    </>
  );
}

export function DependencyRows({
  candidates,
  dependsOn,
  blocks,
  disabled,
  onChange,
  onOpen,
  managed = false,
  tone,
}: {
  candidates: DependencyLink[];
  dependsOn: string[];
  blocks: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
  onOpen: (id: string) => void;
  managed?: boolean;
  tone: Tone;
}) {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const pick = (ids: string[]) => ids.flatMap((i) => (byId.has(i) ? [byId.get(i)!] : []));
  const blocking = pick(blocks);
  const blockedBy = pick(dependsOn);
  if (managed) {
    return (
      <DependsOnRow
        tone={tone}
        candidates={candidates}
        dependsOn={dependsOn}
        items={blockedBy}
        blocking={blocking}
        disabled={disabled}
        onChange={onChange}
        onOpen={onOpen}
      />
    );
  }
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
            buttonClassName={PANEL_VALUE} bare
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
