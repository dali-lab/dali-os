import { PersonPicker, type PersonOption } from "~/components/ui/PersonPicker";

export type PiPerson = { userId: string; name: string; photoUrl?: string | null };

const toPerson = (p: PiPerson): PersonOption => ({ id: p.userId, name: p.name, photoUrl: p.photoUrl ?? null });

export function PiPicker({
  value,
  pi,
  coreMembers,
  onChange,
  ariaLabel = "PI",
  disabled,
}: {
  value: string | null;
  pi: PiPerson | null;
  coreMembers: PiPerson[];
  onChange: (userId: string | null) => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <PersonPicker
      people={coreMembers.map(toPerson)}
      value={value}
      selectedPerson={pi ? toPerson(pi) : null}
      onChange={onChange}
      clearLabel="No PI"
      placeholder="No PI"
      noMatchesLabel="No Core members match that search."
      ariaLabel={ariaLabel}
      disabled={disabled}
    />
  );
}
