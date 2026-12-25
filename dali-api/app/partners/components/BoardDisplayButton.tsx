import { SlidersHorizontal } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Popover, Select } from "~/components/ui/floating";
import { Toggle } from "~/components/ui/Toggle";
import { CARD_SORTS, CARD_SORT_LABELS, type PartnerBoardPrefs, type PartnerCardSort } from "../lib/partner-board";

/** How the board looks to the person viewing it: the order of its cards, and the ones usually kept out of the way. */
export function BoardDisplayButton({
  prefs,
  counts,
  onChange,
}: {
  prefs: PartnerBoardPrefs;
  counts: { paused: number; rejectedPastTerms: number };
  onChange: (patch: Partial<PartnerBoardPrefs>) => void;
}) {
  return (
    <Popover
      ariaLabel="Display"
      trigger={
        <Button variant="secondary">
          <SlidersHorizontal className="size-icon-sm" aria-hidden /> Display
        </Button>
      }
    >
      <div className="flex w-64 flex-col gap-3 p-1">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-foreground">Order cards by</span>
          <Select<PartnerCardSort>
            ariaLabel="Order cards by"
            value={prefs.sort}
            options={CARD_SORTS.map((sort) => ({ value: sort, label: CARD_SORT_LABELS[sort] }))}
            onChange={(sort) => onChange({ sort })}
          />
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm text-foreground">Also show</legend>
          <ShowToggle
            label="Paused"
            count={counts.paused}
            checked={prefs.showPaused}
            onChange={(showPaused) => onChange({ showPaused })}
          />
          <ShowToggle
            label="Rejected in past terms"
            count={counts.rejectedPastTerms}
            checked={prefs.showRejectedPastTerms}
            onChange={(showRejectedPastTerms) => onChange({ showRejectedPastTerms })}
          />
        </fieldset>
      </div>
    </Popover>
  );
}

function ShowToggle({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Toggle
      tone="os"
      className="w-full flex-row-reverse [&>span:last-child]:flex-1"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      label={
        <span className="flex justify-between gap-3">
          {label} <span className="tabular-nums text-muted-foreground">{count}</span>
        </span>
      }
    />
  );
}
