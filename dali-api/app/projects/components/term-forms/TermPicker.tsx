import { useNavigate } from "react-router";
import { ChevronDown } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { useSelectTriggerClass } from "~/components/ui/floating/os-styles";
import {
  pickerCount,
  termFormHref,
  termLabel,
  type TermFormSlot,
  type TermFormStateName,
} from "~/projects/lib/term-forms-copy";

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
    <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </div>
  );
}

export function TermPicker({ slot, selected, picker }: { slot: TermFormSlot; selected: { id: string; code: string } | null; picker: PickerData }) {
  const navigate = useNavigate();
  const go = (termId: string) => navigate(termFormHref(slot, termId));
  const recent = picker.collected.slice(0, VISIBLE_COLLECTED);
  const older = picker.collected.slice(VISIBLE_COLLECTED);
  const triggerClass = useSelectTriggerClass();

  return (
    <Menu
      ariaLabel="Term"
      trigger={(open) => (
        <button type="button" className={triggerClass}>
          {selected ? `For ${termLabel(selected.code)}` : "Pick a term"}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${open ? "rotate-180" : ""}`}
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
            {termLabel(picker.upcoming.code)}
          </Menu.Item>
          {picker.collected.length > 0 && <Menu.Separator />}
        </>
      )}
      {picker.collected.length > 0 && <GroupLabel>Collected</GroupLabel>}
      {recent.map((c) => (
        <Menu.Item key={c.term.id} checked={selected?.id === c.term.id} shortcut={pickerCount(c.counts)} onSelect={() => go(c.term.id)}>
          {termLabel(c.term.code)}
        </Menu.Item>
      ))}
      {older.length > 0 && (
        <Menu.Sub label="Show older terms">
          {older.map((c) => (
            <Menu.Item key={c.term.id} checked={selected?.id === c.term.id} shortcut={pickerCount(c.counts)} onSelect={() => go(c.term.id)}>
              {termLabel(c.term.code)}
            </Menu.Item>
          ))}
        </Menu.Sub>
      )}
    </Menu>
  );
}
