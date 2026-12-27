import { useEffect, useRef, useState } from 'react'
import { createRecordPlayerSound, type PlayerState, type RecordPlayerSound } from './music'
import { TRACKS } from './tracks'

/**
 * A turntable on the shelf that plays winter songs when clicked, with a small player on the shelf
 * front while it is on. It is always off when Home opens; the music pauses when the tab is hidden
 * and stops when Home is left.
 */
export default function RecordPlayer() {
  const sound = useRef<RecordPlayerSound | null>(null)
  const [on, setOn] = useState(false)
  const [state, setState] = useState<PlayerState>({ track: 0, playing: false, progress: 0, elapsed: 0, duration: 0 })

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) sound.current?.pause()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      sound.current?.destroy()
      sound.current = null
    }
  }, [])

  const player = () => (sound.current ??= createRecordPlayerSound(setState))

  const toggle = () => {
    if (on) {
      player().pause()
      setOn(false)
    } else {
      player().play()
      setOn(true)
    }
  }

  const track = TRACKS[state.track]
  const spinning = on && state.playing

  return (
    <>
      <button
        type="button"
        className="wi-record"
        data-playing={spinning || undefined}
        aria-pressed={on}
        aria-label={on ? 'Turn off the record player' : 'Play winter songs'}
        onClick={toggle}
      >
        <svg viewBox="0 0 170 70" aria-hidden="true" focusable="false">
          <path d="M6 30 H164 L170 44 H0 Z" fill="#8A5236" />
          <rect x="0" y="44" width="170" height="22" rx="3" fill="#6B3E2A" />
          <rect x="0" y="64" width="170" height="6" rx="2" fill="#4A2A1C" />
          <circle cx="150" cy="55" r="3.5" fill="#C8A060" />
          <circle cx="138" cy="55" r="3.5" fill="#3A2218" />
          <g transform="translate(72 36) scale(1 0.26)">
            <circle r="62" fill="#3A2218" />
            <g className="wi-record-disc">
              <circle r="58" fill="#14141A" />
              <circle r="48" fill="none" stroke="#24242C" strokeWidth="2" />
              <circle r="38" fill="none" stroke="#24242C" strokeWidth="2" />
              <path d="M0 -56 A56 56 0 0 1 40 -39 L 20 -20 A28 28 0 0 0 0 -28 Z" fill="#FFFFFF" opacity="0.08" />
              <circle r="20" fill="#2F5FB5" />
              <circle cx="0" cy="-12" r="4" fill="#B1CCF6" />
              <circle r="2.5" fill="#E9EDF3" />
            </g>
          </g>
          <circle cx="146" cy="32" r="5" fill="#C9CED6" />
          <g className="wi-record-arm">
            <path d="M146 32 L 128 20 L 104 30" fill="none" stroke="#C9CED6" strokeWidth="2.5" strokeLinecap="round" />
            <rect x="98" y="27" width="9" height="6" rx="1.5" fill="#E9EDF3" />
          </g>
        </svg>
      </button>
      {on && (
        <div className="wi-player" role="group" aria-label="Now playing">
          <button
            type="button"
            className="wi-player-button"
            aria-label={state.playing ? 'Pause' : 'Play'}
            onClick={() => (state.playing ? player().pause() : player().play())}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              {state.playing ? <path d="M4 3h3v10H4zM9 3h3v10H9z" /> : <path d="M5 3l8 5-8 5z" />}
            </svg>
          </button>
          <span className="wi-player-title">{track.title}</span>
          <button type="button" className="wi-player-button" aria-label="Next song" onClick={() => player().next()}>
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M3 3l7 5-7 5zM11 3h2v10h-2z" />
            </svg>
          </button>
          <SeekBar state={state} onSeek={(f) => player().seek(f)} onSkip={(s) => player().skip(s)} />
        </div>
      )}
    </>
  )
}

function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The song's progress, which can be clicked or dragged to jump within it, or stepped with the arrow keys. */
function SeekBar({
  state,
  onSeek,
  onSkip,
}: {
  state: PlayerState
  onSeek: (fraction: number) => void
  onSkip: (seconds: number) => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)

  const at = (clientX: number) => {
    const box = bar.current!.getBoundingClientRect()
    return box.width > 0 ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) : 0
  }

  const shown = dragging ?? state.progress

  return (
    <div
      ref={bar}
      className="wi-player-seek"
      role="slider"
      tabIndex={0}
      aria-label="Song position"
      aria-valuemin={0}
      aria-valuemax={Math.round(state.duration)}
      aria-valuenow={Math.round(state.elapsed)}
      aria-valuetext={`${clock(state.elapsed)} of ${clock(state.duration)}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId)
        setDragging(at(e.clientX))
      }}
      onPointerMove={(e) => {
        if (dragging !== null) setDragging(at(e.clientX))
      }}
      onPointerUp={(e) => {
        if (dragging === null) return
        onSeek(at(e.clientX))
        setDragging(null)
      }}
      onPointerCancel={() => setDragging(null)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0
        if (step) {
          e.preventDefault()
          onSkip(step)
        } else if (e.key === 'Home') {
          e.preventDefault()
          onSeek(0)
        }
      }}
    >
      <div className="wi-player-track">
        <div className="wi-player-fill" data-dragging={dragging !== null || undefined} style={{ transform: `scaleX(${shown})` }} />
      </div>
      <div className="wi-player-knob" style={{ left: `${shown * 100}%` }} />
    </div>
  )
}
