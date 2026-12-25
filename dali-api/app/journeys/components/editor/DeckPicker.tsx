import { SkeletonRows } from "~/components/ui/Skeleton";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useEffect, useRef, useState } from "react";
import { Presentation } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { SearchInput } from "~/components/ui/SearchInput";
import type { DeckOption } from "~/journeys/lib/journey-decks.server";

export const DECK_SEARCH_URL = "/journeys/decks";
const SEARCH_DELAY_MS = 250;

function useDeckSearch(open: boolean, query: string) {
  const [state, setState] = useState<{ q: string; decks: DeckOption[] } | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`${DECK_SEARCH_URL}?${new URLSearchParams({ q })}`, { credentials: "include", signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ decks: DeckOption[] }>) : { decks: [] }))
        .then((body) => setState({ q, decks: body.decks }))
        .catch(() => {});
    }, q ? SEARCH_DELAY_MS : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, q]);
  return state && state.q === q ? state.decks : null;
}

const updated = (iso: string) =>
  `Edited ${new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;

/** Search the Drive decks you can open and pick one. */
export function DeckPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (deck: DeckOption) => void }) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const decks = useDeckSearch(open, query);
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} labelledBy="deck-picker-title" initialFocusRef={searchRef} containerClassName={modalCardClass("medium")}>
      <ModalHeader titleId="deck-picker-title" title="Use a Drive deck" subtitle="Decks you can open in Drive" onClose={onClose} />
      <div className="px-5 pb-5">
        <SearchInput
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search decks"
          aria-label="Search decks"
          containerClassName="w-full"
        />
        <div className="mt-3 max-h-80 overflow-y-auto" aria-busy={decks === null}>
          {decks === null ? (
            <SkeletonRows rows={4} label="Loading decks" className="px-2" />
          ) : decks.length === 0 ? (
            query.trim() ? (
              <NoResults title="No decks match" onClear={() => setQuery("")}>
                Try another word from the deck's title.
              </NoResults>
            ) : (
              <EmptyState art="blank-slide" title="No decks yet">
                Decks you make or can open in Drive show up here.
              </EmptyState>
            )
          ) : (
            <ul className="flex flex-col gap-1">
              {decks.map((deck) => (
                <li key={deck.id}>
                  <button
                    type="button"
                    onClick={() => onPick(deck)}
                    className="flex w-full items-center gap-3 rounded-os-item px-3 py-2.5 text-left transition-colors hover:bg-os-hover"
                  >
                    <Presentation className="size-icon shrink-0 text-os-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{deck.title || "Untitled deck"}</span>
                      <span className="block text-xs text-muted-foreground">{updated(deck.updatedAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
