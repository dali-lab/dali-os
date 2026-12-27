import { useEffect, useState, type ReactNode } from 'react'
import dayArt from '~/assets/landing/baker/day.png'
import nightArt from '~/assets/landing/baker/night.png'
import { bakerScene, darknessInHanover } from './scene'
import './baker.css'

// Where the art draws Baker's two clock faces, in art pixels (the right one is foreshortened).
const CLOCKS = [
  { cx: 179.5, cy: 120.5, sx: 1 },
  { cx: 195.5, cy: 120.5, sx: 0.45 },
]

/** The page's full-bleed ground: Baker tower over the Green, fading between day and night with Hanover's sky, with the clock showing Hanover time. `children` are the blocks laid over it. */
export default function BakerHero({
  now,
  greeting,
  detail,
  action,
  children,
}: {
  now: number
  greeting: string
  detail?: string
  action?: ReactNode
  children?: ReactNode
}) {
  const [time, setTime] = useState(now)
  useEffect(() => {
    const id = setInterval(() => setTime(Date.now()), 30_000)
    setTime(Date.now())
    return () => clearInterval(id)
  }, [])

  const date = new Date(time)
  const scene = bakerScene(date)
  const hourDeg = (scene.hour % 12) * 30 + scene.minute / 2
  const minuteDeg = scene.minute * 6

  return (
    <section
      className="baker-hero"
      data-night={scene.night || undefined}
      aria-label={`Baker tower, ${scene.night ? 'night' : 'day'}`}
    >
      <div className="baker-ground">
        <svg className="baker-art" viewBox="0 26 288 172" aria-hidden>
          <image href={dayArt} width="288" height="216" />
          <image href={nightArt} width="288" height="216" className="baker-night" style={{ opacity: darknessInHanover(date) }} />
          {CLOCKS.map((c) => (
            <g key={c.cx} transform={`translate(${c.cx} ${c.cy}) scale(${c.sx} 1)`} className="baker-hands">
              <line y2="-2.6" strokeWidth="1.1" transform={`rotate(${hourDeg})`} />
              <line y2="-4.2" strokeWidth="0.7" transform={`rotate(${minuteDeg})`} />
            </g>
          ))}
        </svg>
      </div>
      <div className="baker-scroll">
        <div className="baker-layout">
          <div className="baker-copy">
            <p className="baker-overline">Hanover · {scene.label}</p>
            <h1 className="baker-heading">{greeting}</h1>
            {detail && <p className="baker-detail">{detail}</p>}
            {action}
          </div>
          {children}
        </div>
      </div>
    </section>
  )
}
