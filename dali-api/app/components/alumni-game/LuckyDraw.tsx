import { useEffect, useRef, useState, type ReactNode } from "react";
import { preload } from "react-dom";
import { playSfx, startBuildup, stopBuildup, type SfxName } from "./sound";
import { DRAW_COST, RARITY_ODDS, drawPool } from "./lucky-draw";
import type { Rarity } from "./pixel-avatar";
import turnSheet from "~/assets/alumni-lab/ui/gacha-turn.png";
import dropS from "~/assets/alumni-lab/ui/gacha-drop-s.png";
import dropA from "~/assets/alumni-lab/ui/gacha-drop-a.png";
import dropB from "~/assets/alumni-lab/ui/gacha-drop-b.png";
import ballS from "~/assets/alumni-lab/ui/gacha-ball-s.png";
import ballA from "~/assets/alumni-lab/ui/gacha-ball-a.png";
import ballB from "~/assets/alumni-lab/ui/gacha-ball-b.png";
import coinArt from "~/assets/alumni-lab/ui/icon-coin.png";

export const BALL_ART: Record<Rarity, string> = { S: ballS, A: ballA, B: ballB };
export const DROP_ART: Record<Rarity, string> = { S: dropS, A: dropA, B: dropB };
export const FRAME_MS = 83;
export const TURN_FRAMES = 6;
export const DROP_FRAMES = 37;
export const TURN_MS = TURN_FRAMES * FRAME_MS;
export const DROP_MS = DROP_FRAMES * FRAME_MS;
const FRAME_W = 280;
const FRAME_H = 460;
const WIN_SFX: Record<Rarity, SfxName> = { S: "winS", A: "winA", B: "winB" };

export type DrawPrize = { id: string; label: string; rarity: Rarity };
export type DrawResult = { prize: DrawPrize } | { error: string };

type Phase =
  | { kind: "idle" }
  | { kind: "turning" }
  | { kind: "dropping"; prize: DrawPrize }
  | { kind: "won"; prize: DrawPrize; open: boolean };

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function LuckyDraw({
  coins,
  owned,
  canDraw,
  onDraw,
  onWin,
  prizeArt,
}: {
  coins: number;
  owned: readonly string[];
  canDraw: boolean;
  onDraw: () => Promise<DrawResult>;
  onWin: (prize: DrawPrize) => void;
  prizeArt?: (prize: DrawPrize) => ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [frame, setFrame] = useState(0);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (ticker.current) clearInterval(ticker.current);
    if (timer.current) clearTimeout(timer.current);
    ticker.current = null;
    timer.current = null;
    stopBuildup();
  };
  useEffect(() => stop, []);

  for (const src of Object.values(DROP_ART)) preload(src, { as: "image" });

  const left = drawPool(owned).length;
  const busy = phase.kind === "turning" || phase.kind === "dropping";
  const disabled = !canDraw || busy || left === 0 || coins < DRAW_COST;
  const won = phase.kind === "won" ? phase.prize : null;

  function play(frames: number, loop: boolean) {
    if (ticker.current) clearInterval(ticker.current);
    let at = 0;
    setFrame(0);
    ticker.current = setInterval(() => {
      at = loop ? (at + 1) % frames : Math.min(at + 1, frames - 1);
      setFrame(at);
    }, FRAME_MS);
  }

  function reveal(prize: DrawPrize) {
    stop();
    setFrame(DROP_FRAMES - 1);
    setPhase({ kind: "won", prize, open: true });
    playSfx(WIN_SFX[prize.rarity]);
    onWin(prize);
  }

  async function draw() {
    stop();
    setPhase({ kind: "turning" });
    startBuildup();
    const still = prefersReducedMotion();
    if (!still) play(TURN_FRAMES, true);
    const started = Date.now();
    const result = await onDraw();
    const wait = still ? 0 : Math.max(0, TURN_MS - (Date.now() - started));
    timer.current = setTimeout(() => {
      if (!("prize" in result)) {
        stop();
        setFrame(0);
        setPhase({ kind: "idle" });
        return;
      }
      if (still) return reveal(result.prize);
      setPhase({ kind: "dropping", prize: result.prize });
      play(DROP_FRAMES, false);
      timer.current = setTimeout(() => reveal(result.prize), DROP_MS);
    }, wait);
  }

  const rank = phase.kind === "dropping" || phase.kind === "won" ? phase.prize.rarity : null;
  const sheetFrame = phase.kind === "turning" ? frame + 1 : frame;
  const sheetFrames = rank ? DROP_FRAMES : TURN_FRAMES + 1;

  return (
    <div className="ag-draw">
      <div className="ag-draw-machine">
        <div
          className="ag-draw-art"
          role="img"
          aria-label="Lucky draw machine"
          data-sheet={rank ? `drop-${rank}` : "turn"}
          data-frame={sheetFrame}
          style={{
            backgroundImage: `url(${rank ? DROP_ART[rank] : turnSheet})`,
            backgroundSize: `${sheetFrames * FRAME_W}px ${FRAME_H}px`,
            backgroundPositionX: `${-sheetFrame * FRAME_W}px`,
          }}
        />
      </div>
      <div className="ag-draw-below">
        <p className="ag-draw-result" role="status">
          {busy
            ? "Turning..."
            : won
              ? `You got ${won.label}! (${won.rarity})`
              : left === 0
                ? "You own everything in the machine."
                : "Each turn gives you something from the store you don't own yet."}
        </p>
        <div className="ag-draw-actions">
          <button
            type="button"
            className="ag-px-btn ag-px-cream"
            data-sfx="click"
            disabled={disabled}
            onClick={draw}
            aria-label={`Draw for ${DRAW_COST} coins`}
          >
            <img className="ag-px-icon" src={coinArt} alt="" />
            {busy ? "..." : `Draw ${DRAW_COST}`}
          </button>
          <ul className="ag-draw-odds" aria-label="Odds">
            {RARITY_ODDS.map((t) => (
              <li key={t.rarity} data-rarity={t.rarity}>
                <img className="ag-px-icon" src={BALL_ART[t.rarity]} alt="" />
                <span>Rank {t.rarity}</span>
                <span>{Math.round(t.chance * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
        {canDraw && left > 0 && coins < DRAW_COST ? (
          <p className="ag-closet-note">You need {DRAW_COST - coins} more coins.</p>
        ) : null}
      </div>
      {phase.kind === "won" && phase.open ? (
        <div className="ag-draw-prize" data-rarity={phase.prize.rarity} role="dialog" aria-label={`You got ${phase.prize.label}`}>
          <span className="ag-draw-prize-burst" aria-hidden />
          <span className="ag-draw-prize-art">
            {prizeArt?.(phase.prize) ?? <img src={BALL_ART[phase.prize.rarity]} alt="" />}
          </span>
          <span className="ag-rarity ag-draw-prize-rank" data-rarity={phase.prize.rarity}>
            {phase.prize.rarity}
          </span>
          <strong className="ag-draw-prize-label">{phase.prize.label}</strong>
          <button
            type="button"
            className="ag-px-btn ag-px-cream"
            data-sfx="click"
            onClick={() => setPhase({ kind: "won", prize: phase.prize, open: false })}
          >
            Nice!
          </button>
        </div>
      ) : null}
    </div>
  );
}
