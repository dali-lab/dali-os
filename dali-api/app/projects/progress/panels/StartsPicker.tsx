import { useMemo, useState } from "react";
import { Popover } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { DeadlineMonth } from "../DeadlinePicker";
import { startSuggestions, toDueAt, type DeadlineContext, type StartBlocker } from "../deadline";
import { formatDay } from "../sprints";
import { PANEL_VALUE } from "./fields";

export function StartsPicker({
  value,
  context,
  blockers,
  disabled,
  onChange,
}: {
  value: string | null;
  context: DeadlineContext;
  blockers: readonly StartBlocker[];
  disabled: boolean;
  onChange: (startsAt: string | null) => void;
}) {
  const suggestions = useMemo(() => startSuggestions(context, blockers), [context, blockers]);
  const [grid, setGrid] = useState(false);
  return (
    <Popover
      ariaLabel="Starts"
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`Starts: ${value ? formatDay(Date.parse(value)) : "Not set"}`}
          className={cn(PANEL_VALUE, !value && "font-normal text-muted-foreground")}
        >
          {value ? formatDay(Date.parse(value)) : "Not set"}
        </button>
      }
    >
      {(close) => (
        <div className="flex w-64 flex-col gap-1 p-1">
          {grid ? (
            <DeadlineMonth
              value={value}
              context={context}
              onPick={(next) => {
                onChange(next.dueAt);
                setGrid(false);
                close();
              }}
              onBack={() => setGrid(false)}
            />
          ) : (
            <>
              <ul className="flex flex-col" aria-label="Start suggestions">
                {suggestions.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(toDueAt(s.dateMs));
                        close();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                    >
                      <span className="min-w-0 truncate">{s.label}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDay(s.dateMs)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <Button variant="ghost" size="sm" onClick={() => setGrid(true)}>
                Other date…
              </Button>
              {value && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onChange(null);
                    close();
                  }}
                >
                  Clear start date
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </Popover>
  );
}
