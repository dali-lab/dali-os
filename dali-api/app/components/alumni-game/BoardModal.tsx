import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { TextArea } from "~/components/ui/TextArea";
import closeArt from "~/assets/alumni-lab/ui/icon-close.png";
import backArt from "~/assets/alumni-lab/ui/icon-back.png";
import { ART } from "./assets";
import { NOTE_COLORS, NOTE_MAX, STICKERS, type NoteColor, type StickerKey } from "./social";
import { playSfx } from "./sound";

export type BoardItem = {
  id: string;
  text: string | null;
  sticker: string | null;
  color: string | null;
  x: number;
  y: number;
  createdAt: string;
  author: { id: string; name: string };
  canRemove: boolean;
};

type Board = { owner: { id: string; name: string; isYou: boolean }; items: BoardItem[]; canAdd: boolean };

// A small, steady tilt per item so the board looks hand-pinned.
export function tiltFor(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (Math.abs(h) % 7) - 3;
}

type Draft = { kind: "note"; text: string; color: NoteColor } | { kind: "sticker"; sticker: StickerKey } | null;

export function BoardModal({
  boardKey,
  onClose,
  onBack,
}: {
  boardKey: string;
  onClose: () => void;
  onBack?: () => void;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"note" | "sticker">("note");
  const [text, setText] = useState("");
  const [color, setColor] = useState<NoteColor>("yellow");
  const [sticker, setSticker] = useState<StickerKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/alumni-game/board?board=${encodeURIComponent(boardKey)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as (Board & { error?: string }) | null;
        if (cancelled) return;
        if (!res.ok || !data?.owner) setError(data?.error ?? "Couldn't open this board.");
        else setBoard(data);
      })
      .catch(() => !cancelled && setError("Couldn't open this board."));
    return () => {
      cancelled = true;
    };
  }, [boardKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const draft: Draft =
    tab === "note" ? (text.trim() ? { kind: "note", text, color } : null) : sticker ? { kind: "sticker", sticker } : null;

  const pin = useCallback(
    async (x: number, y: number) => {
      if (!draft || busy || !board) return;
      setBusy(true);
      setError(null);
      const res = await fetch("/api/alumni-game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intent: "add",
          board: board.owner.id,
          x,
          y,
          ...(draft.kind === "note" ? { text: draft.text, color: draft.color } : { sticker: draft.sticker }),
        }),
      }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { item?: BoardItem; error?: string } | null;
      setBusy(false);
      if (!res?.ok || !data?.item) {
        setError(data?.error ?? "Couldn't pin that. Try again.");
        playSfx("error");
        return;
      }
      playSfx("equip");
      setBoard((b) => (b ? { ...b, items: [...b.items, data.item!] } : b));
      if (draft.kind === "note") setText("");
      else setSticker(null);
    },
    [draft, busy, board],
  );
  const place = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    void pin((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };

  const remove = async (id: string) => {
    const res = await fetch("/api/alumni-game/board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "remove", id }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Couldn't take that down.");
      return;
    }
    setBoard((b) => (b ? { ...b, items: b.items.filter((i) => i.id !== id), canAdd: true } : b));
  };

  const title = board ? (board.owner.isYou ? "Your board" : `${board.owner.name}'s board`) : "Board";

  return (
    <div className="ag-board-backdrop" role="presentation">
      <section className="ag-board" role="dialog" aria-modal="true" aria-label={title}>
        <header className="ag-board-head">
          {onBack ? (
            <button type="button" className="ag-board-back" data-sfx="select" onClick={onBack}>
              <img src={backArt} alt="" /> All boards
            </button>
          ) : null}
          <h2>{title}</h2>
          <button type="button" className="ag-board-close" aria-label="Close board" onClick={onClose}>
            <img src={closeArt} alt="" />
          </button>
        </header>

        <div
          className="ag-board-cork"
          data-placing={draft ? "" : undefined}
          aria-label={draft ? "Click the board to pin it" : undefined}
          onClick={place}
        >
          {board?.items.map((item) => (
            <figure
              key={item.id}
              className={item.text ? "ag-board-note" : "ag-board-sticker"}
              data-color={item.color ?? undefined}
              style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, rotate: `${tiltFor(item.id)}deg` }}
              onClick={(e) => e.stopPropagation()}
            >
              {item.text ? (
                <>
                  <p>{item.text}</p>
                  <figcaption>{item.author.name}</figcaption>
                </>
              ) : (
                <img src={ART[`sticker-${item.sticker}.png`]} alt={`${item.sticker} sticker from ${item.author.name}`} title={item.author.name} />
              )}
              {item.canRemove ? (
                <button type="button" className="ag-board-remove" aria-label="Take it down" onClick={() => void remove(item.id)}>
                  <img src={closeArt} alt="" />
                </button>
              ) : null}
            </figure>
          ))}
          {board && board.items.length === 0 ? (
            <p className="ag-board-empty">
              {board.owner.isYou ? "Notes and stickers from other alumni show up here." : "Nothing here yet. Leave the first note."}
            </p>
          ) : null}
          {!board && !error ? <p className="ag-board-empty">Loading...</p> : null}
        </div>

        {error ? <p className="ag-board-error" role="alert">{error}</p> : null}

        {board?.canAdd ? (
          <div className="ag-board-tools">
            <div className="ag-board-tabs" role="group" aria-label="Add to the board">
              {(["note", "sticker"] as const).map((t) => (
                <button key={t} type="button" className="ag-filter" aria-pressed={tab === t} data-selected={tab === t || undefined} onClick={() => setTab(t)}>
                  {t === "note" ? "Note" : "Sticker"}
                </button>
              ))}
            </div>
            {tab === "note" ? (
              <div className="ag-board-compose">
                <TextArea
                  value={text}
                  onChange={(e) => setText(e.target.value.slice(0, NOTE_MAX))}
                  maxLength={NOTE_MAX}
                  rows={2}
                  resize="none"
                  placeholder="Write a note"
                  aria-label="Note"
                  className="ag-board-text"
                />
                <div className="ag-board-colors" role="radiogroup" aria-label="Note color">
                  {NOTE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={color === c}
                      aria-label={c}
                      className="ag-board-color"
                      data-color={c}
                      onClick={() => setColor(c)}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="ag-board-stickers" role="radiogroup" aria-label="Sticker">
                {STICKERS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={sticker === k}
                    aria-label={k}
                    className="ag-board-pick"
                    onClick={() => setSticker(sticker === k ? null : k)}
                  >
                    <img src={ART[`sticker-${k}.png`]} alt="" />
                  </button>
                ))}
              </div>
            )}
            <div className="ag-board-place">
              <p className="ag-board-hint">
                {draft ? "Click the board where it should go." : tab === "note" ? "Write something, then click the board." : "Pick a sticker, then click the board."}
              </p>
              <button
                type="button"
                className="ag-px-btn ag-px-green ag-board-pin"
                data-sfx="none"
                disabled={!draft || busy}
                onClick={() => void pin(0.15 + Math.random() * 0.7, 0.15 + Math.random() * 0.7)}
              >
                Pin it anywhere
              </button>
            </div>
          </div>
        ) : board ? (
          <p className="ag-board-hint">You've filled your space on this board. Take something down to add more.</p>
        ) : null}
      </section>
    </div>
  );
}
