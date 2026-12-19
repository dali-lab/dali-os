import { useEffect, useState } from "react";
import { SearchInput } from "~/components/ui/SearchInput";
import closeArt from "~/assets/alumni-lab/ui/icon-close.png";
import { ART } from "./assets";

type Listing = { key: string; name: string; kind: "npc" | "alum"; notes: number; isYou: boolean };

export function BoardDirectory({ onPick, onClose }: { onPick: (key: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [boards, setBoards] = useState<Listing[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/alumni-game/boards${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`)
        .then(async (res) => {
          const data = (await res.json().catch(() => null)) as { boards?: Listing[] } | null;
          if (cancelled) return;
          if (!res.ok || !data?.boards) setError("Couldn't load the boards.");
          else {
            setError(null);
            setBoards(data.boards);
          }
        })
        .catch(() => !cancelled && setError("Couldn't load the boards."));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="ag-board-backdrop" role="presentation">
      <section className="ag-board ag-board-directory" role="dialog" aria-modal="true" aria-label="Everyone's boards">
        <header className="ag-board-head">
          <h2>Everyone's boards</h2>
          <button type="button" className="ag-board-close" aria-label="Close boards" onClick={onClose}>
            <img src={closeArt} alt="" />
          </button>
        </header>
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name"
          aria-label="Search boards by name"
          containerClassName="ag-shelf-search"
        />
        {error ? (
          <p className="ag-board-error" role="alert">
            {error}
          </p>
        ) : null}
        {boards && boards.length === 0 ? (
          <p className="ag-board-empty">{query.trim() ? `No boards match "${query.trim()}".` : "No boards yet."}</p>
        ) : null}
        <ul className="ag-board-list">
          {boards?.map((b) => (
            <li key={b.key}>
              <button type="button" className="ag-board-row" data-sfx="select" onClick={() => onPick(b.key)}>
                <img src={ART["action-board.png"]} alt="" />
                <span className="ag-board-row-name">
                  {b.isYou ? `${b.name} (you)` : b.name}
                  {b.kind === "npc" ? <span className="ag-board-row-tag">Lab regular</span> : null}
                </span>
                <span className="ag-board-row-count">{b.notes} pinned</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
