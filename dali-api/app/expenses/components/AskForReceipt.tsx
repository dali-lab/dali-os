import { PersonLabel } from "~/components/ui/PersonPicker";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useState } from "react";
import { Button } from "~/components/ui/Button";
import { Radio } from "~/components/ui/Radio";
import { SearchInput } from "~/components/ui/SearchInput";
import { Popover } from "~/components/ui/floating";
import { formatCents } from "../lib/money";
import { formatDay } from "./format";
import type { ChargeRow, PersonRow } from "./types";

export const ALL_HOLDERS = "all";

export function receiptAskTarget(holders: PersonRow[], choice: string): { userId: string | null; label: string } {
  if (choice === ALL_HOLDERS) return { userId: null, label: "Send to all" };
  const person = holders.find((h) => h.id === choice);
  return { userId: choice, label: person ? `Send to ${person.name.split(" ")[0]}` : "Send" };
}

export function AskForReceipt({
  charge,
  holders,
  busy,
  onSend,
}: {
  charge: ChargeRow;
  holders: PersonRow[];
  busy: boolean;
  onSend: (userId: string | null) => void;
}) {
  return (
    <Popover
      ariaLabel="Who had the card?"
      trigger={<Button size="sm" variant="secondary" disabled={busy}>Ask for receipt</Button>}
    >
      {(close) => (
        <AskPanel
          charge={charge}
          holders={holders}
          onCancel={close}
          onSend={(userId) => {
            close();
            onSend(userId);
          }}
        />
      )}
    </Popover>
  );
}

function AskPanel({
  charge,
  holders,
  onCancel,
  onSend,
}: {
  charge: ChargeRow;
  holders: PersonRow[];
  onCancel: () => void;
  onSend: (userId: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState("");
  const shown = holders.filter((h) => h.name.toLowerCase().includes(query.trim().toLowerCase()));
  const target = receiptAskTarget(holders, choice);
  return (
    <div className="flex w-72 flex-col gap-3 p-1">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-foreground">Who had the card?</h3>
        <p className="text-xs text-muted-foreground">
          {charge.merchant}, {formatCents(charge.amountCents)} on {formatDay(charge.postedAt)}. They get a notification with a link to file it.
        </p>
      </div>
      {holders.length > 6 && (
        <SearchInput size="sm" aria-label="Search card holders" placeholder="Search card holders" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <div role="radiogroup" aria-label="Card holders" className="flex max-h-56 flex-col gap-2 overflow-y-auto">
        {shown.map((h) => (
          <Radio key={h.id} name={`ask-${charge.id}`} label={<PersonLabel name={h.name} photoUrl={h.photoUrl} />} checked={choice === h.id} onChange={() => setChoice(h.id)} />
        ))}
        {shown.length === 0 && holders.length > 0 && <NoResults compact title="No card holders match" onClear={() => setQuery("")} className="py-3" />}
        <Radio
          name={`ask-${charge.id}`}
          label={`Not sure who, ask all ${holders.length} holder${holders.length === 1 ? "" : "s"}`}
          checked={choice === ALL_HOLDERS}
          onChange={() => setChoice(ALL_HOLDERS)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button disabled={!choice} onClick={() => onSend(target.userId)}>{target.label}</Button>
      </div>
    </div>
  );
}
