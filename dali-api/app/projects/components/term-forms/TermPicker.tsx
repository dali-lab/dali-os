import { termCodeLabel } from "~/lib/display";
import { useNavigate } from "react-router";
import { ChevronDown } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { fieldTriggerClass } from "~/components/ui/field-styles";
import { cn } from "~/lib/cn";
import { pickerCount, termFormHref, type TermFormSlot, type TermFormStateName } from "~/projects/lib/term-forms-copy";

export type PickerData = {
  upcoming: { id: string; code: string } | null;
  collected: {
    term: { id: string; code: string };
    state: TermFormStateName;
    counts: { responded: number; expected: number | null; levelUp: { decided: number } | null };
  }[];
};

const VISIBLE_COLLECTED = 4;

function GroupLabel({ children }: { children: string }) {
  return (
    <div className="px-2.5 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </div>
  );
}

export function TermPicker({ slot, selected, picker }: { slot: TermFormSlot; selected: { id: string; code: string } | null; picker: PickerData }) {
  const navigate = useNavigate();
  const go = (termId: string) => navigate(termFormHref(slot, termId));
  const recent = picker.collected.slice(0, VISIBLE_COLLECTED);
  const older = picker.collected.slice(VISIBLE_COLLECTED);
  const triggerClass = cn(fieldTriggerClass("sm"), "inline-flex items-center gap-1.5 whitespace-nowrap");

  return (
    <Menu
      ariaLabel="Term"
      trigger={(open) => (
        <button type="button" className={triggerClass}>
          {selected ? `For ${termCodeLabel(selected.code)}` : "Pick a term"}
          <ChevronDown
            className={`size-icon-sm shrink-0 text-muted-foreground transition-transform duration-open ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
      )}
    >
      {picker.upcoming && (
        <>
          <GroupLabel>Not open yet</GroupLabel>
          <Menu.Item
            checked={selected?.id === picker.upcoming.id}
            shortcut="Not open"
            onSelect={() => go(picker.upcoming!.id)}
          >
            {termCodeLabel(picker.upcoming.code)}
          </Menu.Item>
          {picker.collected.length > 0 && <Menu.Separator />}
        </>
      )}
      {picker.collected.length > 0 && <GroupLabel>Collected</GroupLabel>}
      {recent.map((c) => (
        <Menu.Item key={c.term.id} checked={selected?.id === c.term.id} shortcut={pickerCount(c.counts)} onSelect={() => go(c.term.id)}>
          {termCodeLabel(c.term.code)}
        </Menu.Item>
      ))}
      {older.length > 0 && (
        <Menu.Sub label="Show older terms">
          {older.map((c) => (
            <Menu.Item key={c.term.id} checked={selected?.id === c.term.id} shortcut={pickerCount(c.counts)} onSelect={() => go(c.term.id)}>
              {termCodeLabel(c.term.code)}
            </Menu.Item>
          ))}
        </Menu.Sub>
      )}
    </Menu>
  );
}
