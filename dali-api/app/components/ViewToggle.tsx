import { useEffect, useState } from "react";
import { LayoutGrid, List } from "lucide-react";
import { Segmented } from "~/components/ui/Segmented";
import { readStorage, writeStorage } from "~/lib/safe-storage";

export type ListView = "list" | "card";

/** Persisted list-vs-card preference, scoped by `storageKey`. */
export function useViewPreference(storageKey: string, fallback: ListView = "list"): [
  ListView,
  (next: ListView) => void,
] {
  const [view, setView] = useState<ListView>(fallback);
  // Hydrate from localStorage on the client only — guards against SSR mismatch.
  useEffect(() => {
    const stored = readStorage(storageKey);
    if (stored === "list" || stored === "card") setView(stored);
  }, [storageKey]);

  const set = (next: ListView) => {
    setView(next);
    writeStorage(storageKey, next);
  };

  return [view, set];
}

export function ViewToggle({
  value,
  onChange,
}: {
  value: ListView;
  onChange: (next: ListView) => void;
}) {
  return (
    <Segmented
      ariaLabel="View"
      value={value}
      onChange={onChange}
      options={[
        { value: "list", label: "List", ariaLabel: "List view", icon: List },
        { value: "card", label: "Cards", ariaLabel: "Card view", icon: LayoutGrid },
      ]}
    />
  );
}
