import { useEffect, useState } from "react";
import { MultiSelectList } from "~/components/ui/floating";
import { matchesQuery } from "~/components/ui/floating/search";
import { personOption } from "~/components/ui/PersonPicker";
import { searchMentionableUsers, type MentionUser } from "~/lib/mention-search";
import { useFetchedJson } from "./use-fetched-json";

const OWNER_OPTIONS = [
  { value: "me", label: "Owned by you" },
  { value: "others", label: "Owned by others" },
];
const DEBOUNCE_MS = 150;

const presetLabel = (owner: string) => OWNER_OPTIONS.find((o) => o.value === owner)?.label;

/** What the Owner chip says, looking the person up by id so a shared or reloaded link names them too. */
export function useOwnerName(owner: string): string {
  const preset = presetLabel(owner);
  const card = useFetchedJson<{ member: { name: string } }>(owner && !preset ? `/api/mentions/card?id=${encodeURIComponent(owner)}` : null);
  if (!owner) return "";
  return preset ?? (card.status === "ready" ? card.data.member.name : card.status === "error" ? "Someone" : "…");
}

/** You, others, or one lab member found by name. */
export function OwnerPicker({ value, onChange, autoFocus }: { value: string; onChange: (owner: string) => void; autoFocus: boolean }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; people: MentionUser[] }>({ q: "", people: [] });
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let live = true;
    const timer = setTimeout(async () => {
      const people = await searchMentionableUsers(q);
      if (live) setFound({ q, people });
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);
  const searched = found.q === q;
  const people = q && searched ? found.people.map((p) => personOption({ ...p, secondary: `@${p.handle}` })) : [];
  return (
    <MultiSelectList
      values={value ? [value] : []}
      options={[...OWNER_OPTIONS.filter((o) => matchesQuery(o, q)), ...people]}
      onToggle={(v) => onChange(v === value ? "" : v)}
      onQueryChange={setQuery}
      filterLocally={false}
      ariaLabel="Owner"
      searchPlaceholder="Search people"
      noMatchesLabel={searched ? "No people match that search." : "Searching"}
      autoFocus={autoFocus}
    />
  );
}
