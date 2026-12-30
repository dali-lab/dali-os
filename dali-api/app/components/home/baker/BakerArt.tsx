import { useEffect, useState } from 'react'
import dayArt from '~/assets/landing/baker/day.png'
import nightArt from '~/assets/landing/baker/night.png'
import { bakerScene, darknessInHanover, type BakerScene } from './scene'

// Where the art draws Baker's two clock faces, in art pixels (the right one is foreshortened).
const CLOCKS = [
  { cx: 179.5, cy: 120.5, sx: 1 },
  { cx: 195.5, cy: 120.5, sx: 0.45 },
]

/** Hanover's time and sky, kept current while the page is open. */
export function useHanoverScene(now: number): { scene: BakerScene; darkness: number } {
  const [time, setTime] = useState(now)
  useEffect(() => {
    const id = setInterval(() => setTime(Date.now()), 30_000)
    setTime(Date.now())
    return () => clearInterval(id)
  }, [])
  const date = new Date(time)
  return { scene: bakerScene(date), darkness: darknessInHanover(date) }
}

/** Baker tower over the Green, fading between day and night, with the clock showing Hanover time. */
export function BakerArt({
  scene,
  darkness,
  viewBox,
  preserveAspectRatio,
}: {
  scene: BakerScene
  darkness: number
  viewBox: string
  preserveAspectRatio?: string
}) {
  const hourDeg = (scene.hour % 12) * 30 + scene.minute / 2
  const minuteDeg = scene.minute * 6
  return (
    <svg className="baker-art" viewBox={viewBox} preserveAspectRatio={preserveAspectRatio} aria-hidden>
      <image href={dayArt} width="288" height="216" />
      <image href={nightArt} width="288" height="216" className="baker-night" style={{ opacity: darkness }} />
      {CLOCKS.map((c) => (
        <g key={c.cx} transform={`translate(${c.cx} ${c.cy}) scale(${c.sx} 1)`} className="baker-hands">
          <line y2="-2.6" strokeWidth="1.1" transform={`rotate(${hourDeg})`} />
          <line y2="-4.2" strokeWidth="0.7" transform={`rotate(${minuteDeg})`} />
        </g>
      ))}
    </svg>
  )
}
