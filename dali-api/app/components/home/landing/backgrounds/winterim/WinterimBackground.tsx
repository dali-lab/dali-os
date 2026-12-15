import { useEffect, useRef, useState } from 'react'
import { isNightInHanover } from '~/components/home/baker/scene'
import { GlobeFront, GlobeScene, ShelfThings, StringLights, WindowView } from './art'
import { useWinterimScene, type WinterimRefs } from './useWinterimScene'
import './winterim.css'

function useHanoverDaylight() {
  const [daylight, setDaylight] = useState(() => !isNightInHanover(new Date()))
  useEffect(() => {
    const id = window.setInterval(() => setDaylight(!isNightInHanover(new Date())), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return daylight
}

/**
 * Winterim: a snow globe of Baker on a windowsill, with snow falling outside. The globe's clock
 * keeps Hanover time, its windows go on and off now and then, and its snow piles up until
 * someone shakes it. The view out the window follows Hanover's daylight.
 */
export default function WinterimBackground() {
  const daylight = useHanoverDaylight()
  const daylightRef = useRef(daylight)
  useEffect(() => {
    daylightRef.current = daylight
  }, [daylight])

  const refs = useRef<WinterimRefs>({
    root: { current: null },
    stage: { current: null },
    globe: { current: null },
    handle: { current: null },
    outside: { current: null },
    inside: { current: null },
    daylight: daylightRef,
  }).current
  useWinterimScene(refs)

  return (
    <div ref={refs.root} className="landing-background landing-winterim" data-daylight={daylight || undefined}>
      <StringLights />
      <WindowView snowRef={refs.outside} />
      <div className="wi-shelf" />
      <ShelfThings />
      <div ref={refs.stage} className="wi-stage">
        <div ref={refs.globe} className="wi-globe">
          <GlobeScene />
          <canvas ref={refs.inside} className="wi-layer" aria-hidden="true" />
          <GlobeFront />
        </div>
        <button ref={refs.handle} type="button" className="wi-handle" aria-label="Shake the snow globe" />
      </div>
    </div>
  )
}
