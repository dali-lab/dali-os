import type { ReactNode } from 'react'
import { BakerArt, useHanoverScene } from './BakerArt'
import './baker.css'

/** The alumni home's header: the whole tower across the page, weathervane to clocks, with the greeting on its sky. */
export default function BakerBanner({
  now,
  greeting,
  detail,
  action,
}: {
  now: number
  greeting: string
  detail?: string
  action?: ReactNode
}) {
  const { scene, darkness } = useHanoverScene(now)
  return (
    <div className="baker-banner-frame">
      <section
        className="baker-banner"
        data-night={scene.night || undefined}
        aria-label={`Baker tower, ${scene.night ? 'night' : 'day'}`}
      >
        <BakerArt scene={scene} darkness={darkness} viewBox="0 26 288 131" preserveAspectRatio="xMidYMin slice" />
        <div className="baker-banner-copy">
          <p className="baker-overline">Hanover · {scene.label}</p>
          <h1 className="baker-heading">{greeting}</h1>
          {detail && <p className="baker-detail">{detail}</p>}
          {action}
        </div>
      </section>
    </div>
  )
}
