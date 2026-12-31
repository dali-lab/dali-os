import type { ReactNode } from 'react'
import { BakerArt, useHanoverScene } from './BakerArt'
import './baker.css'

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
  const { scene, darkness } = useHanoverScene(now)

  return (
    <section
      className="baker-hero"
      data-night={scene.night || undefined}
      aria-label={`Baker tower, ${scene.night ? 'night' : 'day'}`}
    >
      <div className="baker-ground">
        <BakerArt scene={scene} darkness={darkness} viewBox="0 26 288 172" />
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
