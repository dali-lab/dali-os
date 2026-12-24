import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Plus } from "lucide-react";
import { Checkbox } from "~/components/ui/Checkbox";
import { Popover } from "~/components/ui/floating";
import { OS_MENU_ITEM_CLASS, OS_PANEL_CLASS } from "~/components/ui/floating/styles";
import { Segmented, type SegmentedOption } from "~/components/ui/Segmented";
import { cn } from "~/lib/cn";
import { ALL_LEVELS, type Level } from "~/lib/level";
import { isDemotion, isLevelAdvance } from "../lib/level-rules";
import type { DomainLevel } from "../lib/staffing-board";
import { STAFFING_CONTROL } from "./staffing-controls";

type DomainOption = { id: string; name: string };

export function hiredLevelOptions(hired: Level): SegmentedOption<Level>[] {
  return ALL_LEVELS.map((level) =>
    isLevelAdvance(hired, level)
      ? { value: level, label: level, ariaLabel: `${level}, promotion`, icon: ArrowUp, tone: "warning" }
      : {
          value: level,
          label: level,
          ariaLabel: isDemotion(hired, level) ? `${level}, lower level` : `${level}, hired level`,
        },
  );
}

type Props = {
  memberName: string;
  domains: DomainLevel[];
  allDomains: DomainOption[];
  /** The project this card sits on; leave out on Unassigned, where there is no placement to edit. */
  placement?: {
    projectName: string;
    domainIds: string[];
    onToggle: (domainId: string) => void;
  };
  onChangeLevel: (domainId: string, level: Level) => void;
  onAddDomain: (domainId: string, level: Level) => void;
};

export function DomainLevelControl(props: Props) {
  const { memberName, domains, placement } = props;
  const shown = placement ? domains.filter((d) => placement.domainIds.includes(d.domainId)) : domains;
  const panel = <DomainLevelPanel {...props} />;

  if (shown.length === 0) {
    const label = domains.length > 0 ? "Set domain" : "Add a domain";
    return (
      <DomainPopover memberName={memberName} label={`${label} for ${memberName}`} panel={panel}>
        {label}
      </DomainPopover>
    );
  }
  return (
    <>
      {shown.map((d) => (
        <DomainPopover
          key={d.domainId}
          memberName={memberName}
          label={`${d.domainName} ${d.level} for ${memberName}`}
          panel={panel}
        >
          <span className="min-w-0 truncate">{d.domainName}</span>
          <span className="font-bold">{d.level}</span>
        </DomainPopover>
      ))}
    </>
  );
}

function DomainPopover({
  memberName,
  label,
  panel,
  children,
}: {
  memberName: string;
  label: string;
  panel: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Popover
      ariaLabel={`Domains and levels for ${memberName}`}
      panelClassName={cn(OS_PANEL_CLASS, "w-80 max-w-[calc(100vw-1rem)]")}
      trigger={
        <button type="button" aria-label={label} className={STAFFING_CONTROL}>
          {children}
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      }
    >
      {panel}
    </Popover>
  );
}

const SECTION = "px-3 pb-1 pt-1.5 text-xs text-muted-foreground";
const LEVEL_ROW = "flex items-center justify-between gap-3 px-3 py-1.5 text-sm text-foreground";
const RULE = "my-1 border-os-container";

function DomainLevelPanel({ domains, allDomains, placement, onChangeLevel, onAddDomain }: Props) {
  const [adding, setAdding] = useState(false);
  const addList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (adding) addList.current?.querySelector<HTMLElement>("[role='radio']")?.focus();
  }, [adding]);
  const have = new Set(domains.map((d) => d.domainId));
  const available = allDomains.filter((d) => !have.has(d.id));
  const canPromote = domains.some((d) => d.level !== "P3");

  return (
    <div className="flex flex-col">
      {placement && domains.length > 0 && (
        <>
          <p className={SECTION}>Placed on {placement.projectName} as</p>
          {domains.map((d) => (
            <Checkbox
              key={d.domainId}
              label={d.domainName}
              checked={placement.domainIds.includes(d.domainId)}
              onChange={() => placement.onToggle(d.domainId)}
              className="rounded-lg px-3 py-1.5 hover:bg-muted touch:min-h-[40px]"
            />
          ))}
          <hr className={RULE} />
        </>
      )}
      {domains.length > 0 && (
        <>
          <p className={SECTION}>Hired level</p>
          {domains.map((d) => (
            <div key={d.domainId} className={LEVEL_ROW}>
              <span className="min-w-0">{d.domainName}</span>
              <Segmented<Level>
                ariaLabel={`Hired level in ${d.domainName}`}
                activation="manual"
                value={d.level}
                options={hiredLevelOptions(d.level)}
                onChange={(level) => {
                  if (level !== d.level) onChangeLevel(d.domainId, level);
                }}
              />
            </div>
          ))}
          {canPromote && (
            <p className="px-3 pb-1.5 pt-0.5 text-xs text-muted-foreground">
              An arrow marks a promotion. It asks you to confirm, then takes effect right away and Admins are told.
            </p>
          )}
        </>
      )}
      {available.length > 0 && (
        <>
          {domains.length > 0 && <hr className={RULE} />}
          {adding || domains.length === 0 ? (
            <div ref={addList}>
              <p className={SECTION}>Add a domain at</p>
              {available.map((d) => (
                <div key={d.id} className={LEVEL_ROW}>
                  <span className="min-w-0">{d.name}</span>
                  <Segmented<Level>
                    ariaLabel={`Add ${d.name} at`}
                    activation="manual"
                    value=""
                    options={ALL_LEVELS.map((level) => ({ value: level, label: level }))}
                    onChange={(level) => {
                      onAddDomain(d.id, level);
                      setAdding(false);
                    }}
                  />
                </div>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={cn(OS_MENU_ITEM_CLASS, "text-foreground hover:bg-muted")}
            >
              <Plus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              Add a domain
            </button>
          )}
        </>
      )}
    </div>
  );
}
