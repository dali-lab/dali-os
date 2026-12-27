import { useEffect, useRef, useState } from "react";
import { playSfx } from "./sound";
import { REACTION_FRAME_MS, reactionFrameIndex } from "./reaction";

export const CHOICE_ARM_MS = 300;

export type DialogueChoice = { label: string; onPick: () => void };

export type DialogueSpec = {
  name: string;
  portrait: string;
  portraitFrames?: string[];
  lines: string[];
  // Shown on the last line; picking one closes the dialogue via its handler.
  choices?: DialogueChoice[];
};

export function DialogueBox({ spec, onClose }: { spec: DialogueSpec; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [spec]);
  useEffect(() => playSfx("blip"), [index, spec]);
  const last = index >= spec.lines.length - 1;
  const shownAt = useRef(0);
  const choicesShown = last && Boolean(spec.choices?.length);
  useEffect(() => {
    if (choicesShown) shownAt.current = Date.now();
  }, [choicesShown, spec]);
  const pickChoice = (c: DialogueChoice) => {
    if (Date.now() - shownAt.current < CHOICE_ARM_MS) return;
    c.onPick();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.key === "Enter" || e.key === " ") && !(last && spec.choices?.length)) {
        e.preventDefault();
        if (last) onClose();
        else setIndex((i) => i + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, spec, onClose]);

  const portrait = useAnimatedPortrait(spec.portrait, spec.portraitFrames);

  return (
    <section className="ag-dialogue" aria-label={`${spec.name} says`}>
      <div className="ag-dialogue-portrait">
        <img src={portrait} alt="" />
        <span>{spec.name}</span>
      </div>
      <div className="ag-dialogue-body ag-dialogue-bubble">
        <span className="ag-dialogue-tail" aria-hidden />
        <button
          type="button"
          className="ag-dialogue-text"
          data-sfx="none"
          onClick={() => {
            if (!last) setIndex(index + 1);
            else if (!spec.choices?.length) onClose();
          }}
        >
          {spec.lines[index]}
          {!last ? <i className="ag-dialogue-more">▼</i> : null}
        </button>
        <div className="ag-dialogue-nav">
          <button type="button" onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0}>
            ◀ Back
          </button>
          {!last ? (
            <button type="button" onClick={() => setIndex(index + 1)}>
              Next ▶
            </button>
          ) : !spec.choices?.length ? (
            <button type="button" onClick={onClose}>
              Close ✕
            </button>
          ) : null}
        </div>
        {last && spec.choices?.length ? (
          <div className="ag-dialogue-choices">
            {spec.choices.map((c) => (
              <button key={c.label} type="button" onClick={() => pickChoice(c)}>
                ▸ {c.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function useAnimatedPortrait(still: string, frames: string[] | undefined): string {
  const [frame, setFrame] = useState(0);
  const count = frames?.length ?? 0;
  useEffect(() => {
    setFrame(0);
    if (count < 2) return;
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setFrame(count - 1);
      return;
    }
    const start = Date.now();
    const id = setInterval(() => setFrame(reactionFrameIndex(Date.now() - start, count)), REACTION_FRAME_MS);
    return () => clearInterval(id);
  }, [count, frames]);
  return frames?.[frame] ?? still;
}
