import type { ReactNode, RefObject } from 'react'
import { useEffect, useState } from 'react'
import { globeClockAngles } from './clock'
import RecordPlayer from './RecordPlayer'
import { BULB_COLORS, BULBS_PER_SWAG, cycleBulb, startingBulbs, SWAGS } from './lights'
import { nextWalk, nextWalkWait, WALK_MS, type Walk, type WalkerKind } from './walkers'
import { BAKER_WINDOWS, INITIAL_LIT, nextWindowToggle, nextWindowWait } from './windows'

const VIEW = '0 0 760 900'

/** The window behind the globe: the view out (day or night), with its own snow falling on the glass. */
export function WindowView({ snowRef }: { snowRef: RefObject<HTMLCanvasElement | null> }) {
  return (
    <div className="wi-window" aria-hidden="true">
      <div className="wi-glass">
        <div className="wi-moon" />
        <svg className="wi-hills" viewBox="44 560 652 206" focusable="false">
          <path
            className="wi-hills-far"
            d="M44 640 C 170 600 290 610 410 630 C 530 650 610 612 696 602 L696 766 L44 766 Z"
          />
          <path className="wi-hills-near" d="M44 690 C 210 660 410 670 696 676 L696 766 L44 766 Z" />
          <g className="wi-pines">
            <polygon points="66,660 84,590 102,660" />
            <polygon points="94,666 114,606 134,666" />
            <polygon points="618,640 638,560 658,640" />
            <polygon points="652,648 670,586 688,648" />
          </g>
        </svg>
        <Walker />
        <svg className="wi-sill-snow" viewBox="0 0 652 20" preserveAspectRatio="none" focusable="false">
          <path d="M0 20 L0 8 C 40 4 70 9 110 6 C 160 3 200 8 250 6 C 300 4 340 9 390 6 C 440 3 480 8 530 6 C 580 4 620 8 652 6 L652 20 Z" />
        </svg>
        <canvas ref={snowRef} className="wi-layer" />
        <div className="wi-frost wi-frost-left" />
        <div className="wi-frost wi-frost-right" />
        <div className="wi-mullion wi-mullion-across" />
        <div className="wi-mullion wi-mullion-down" />
      </div>
    </div>
  )
}

const FIGURES: Record<WalkerKind, ReactNode> = {
  walker: <Person x={30} />,
  sled: (
    <>
      <Person x={42} />
      <path d="M38 17 L 22 25" stroke="currentColor" strokeWidth="0.8" fill="none" />
      <path d="M6 25 H 22 L 24 27 H 6 Z" />
      <rect x="9" y="22" width="11" height="3" rx="1" />
    </>
  ),
  dog: (
    <>
      <Person x={42} />
      <path d="M38 17 L 28 21" stroke="currentColor" strokeWidth="0.8" fill="none" />
      <ellipse cx="20" cy="23.5" rx="7" ry="3" />
      <circle cx="27.5" cy="21" r="2.4" />
      <path d="M14 22 L 11 19" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <g className="wi-legs" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <path d="M15 25 V 30 M 25 25 V 30" />
        <path className="wi-legs-alt" d="M17 25 V 30 M 23 25 V 30" />
      </g>
    </>
  ),
}

function Person({ x }: { x: number }) {
  return (
    <g transform={`translate(${x - 30} 0)`}>
      <circle cx="30" cy="5" r="3.2" />
      <path d="M26 9.5 C 26 8.5 34 8.5 34 9.5 L 35 21 H 25 Z" />
      <g className="wi-legs" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M28 21 L 26.5 30 M 32 21 L 33.5 30" />
        <path className="wi-legs-alt" d="M28.5 21 L 29.5 30 M 31.5 21 L 30.5 30" />
      </g>
    </g>
  )
}

/** Now and then someone crosses the hill outside, passing behind the globe on the way. */
function Walker() {
  const [walk, setWalk] = useState<Walk | null>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer: number
    let count = 0
    const schedule = (first: boolean) => {
      timer = window.setTimeout(() => {
        count += 1
        setWalk(nextWalk(Math.random, count))
        timer = window.setTimeout(() => {
          setWalk(null)
          schedule(false)
        }, WALK_MS)
      }, nextWalkWait(Math.random, first))
    }
    schedule(true)
    return () => window.clearTimeout(timer)
  }, [])

  if (!walk) return null
  return (
    <div key={walk.id} className="wi-walk" data-direction={walk.direction === 1 ? 'right' : 'left'} data-kind={walk.kind}>
      <svg viewBox="0 0 60 30" focusable="false">
        {FIGURES[walk.kind]}
      </svg>
    </div>
  )
}

/** The scene sealed in the globe: Baker with its wings, clock and windows, on a snowy mound. */
export function GlobeScene() {
  return (
    <svg className="wi-layer" viewBox={VIEW} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="wi-glass" cx="0.5" cy="0.45" r="0.6">
          <stop offset="0" stopColor="#2B3A63" />
          <stop offset="1" stopColor="#1A2340" />
        </radialGradient>
        <radialGradient id="wi-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#F6C46A" stopOpacity="0.35" />
          <stop offset="1" stopColor="#F6C46A" stopOpacity="0" />
        </radialGradient>
        <clipPath id="wi-globe-clip">
          <circle cx="400" cy="400" r="270" />
        </clipPath>
      </defs>
      <circle cx="400" cy="400" r="270" fill="url(#wi-glass)" />
      <g clipPath="url(#wi-globe-clip)">
        <ellipse cx="400" cy="560" rx="240" ry="120" fill="url(#wi-glow)" />
        <g transform="translate(245 163) scale(0.62)">
          <g>
            <polygon points="-116,535 -102,524 20,524 20,535" fill="#4A4658" />
            <rect x="-110" y="535" width="130" height="105" fill="#552D33" />
            <rect x="-114" y="530" width="134" height="6" fill="#FFFFFF" />
            <rect x="-112" y="522" width="38" height="118" fill="#5F3239" />
            <rect x="-115" y="517" width="44" height="6" fill="#FFFFFF" />
            <rect x="-99" y="554" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="-99" y="596" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="-62" y="554" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="-62" y="596" width="12" height="20" rx="2" fill="#3A2228" />
            <rect x="-38" y="554" width="12" height="20" rx="2" fill="#3A2228" />
            <rect x="-38" y="596" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="-14" y="554" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="-14" y="596" width="12" height="20" rx="2" fill="#F6C46A" />
            <polygon points="616,535 602,524 480,524 480,535" fill="#4A4658" />
            <rect x="480" y="535" width="130" height="105" fill="#552D33" />
            <rect x="480" y="530" width="134" height="6" fill="#FFFFFF" />
            <rect x="574" y="522" width="38" height="118" fill="#5F3239" />
            <rect x="571" y="517" width="44" height="6" fill="#FFFFFF" />
            <rect x="587" y="554" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="587" y="596" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="550" y="554" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="550" y="596" width="12" height="20" rx="2" fill="#3A2228" />
            <rect x="526" y="554" width="12" height="20" rx="2" fill="#3A2228" />
            <rect x="526" y="596" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="502" y="554" width="12" height="20" rx="2" fill="#F6C46A" />
            <rect x="502" y="596" width="12" height="20" rx="2" fill="#F6C46A" />
          </g>
          <polygon points="30,514 84,482 416,482 470,514" fill="#4A4658" />
          <rect x="20" y="520" width="460" height="120" fill="#5B3036" />
          <BakerWindows />
          <rect x="200" y="458" width="100" height="182" fill="#663840" />
          <rect x="224" y="538" width="52" height="38" fill="#FFFFFF" />
          <rect x="230" y="552" width="8" height="21" fill="#F6C46A" />
          <path d="M243 573 V548 a7 7 0 0 1 14 0 V573 Z" fill="#F6C46A" />
          <rect x="262" y="552" width="8" height="21" fill="#F6C46A" />
          <polygon points="226,596 250,582 274,596" fill="#FFFFFF" />
          <rect x="230" y="596" width="40" height="44" fill="#FFFFFF" />
          <path d="M238 640 V610 a12 12 0 0 1 24 0 V640 Z" fill="#F6C46A" />
          <rect x="14" y="514" width="472" height="8" fill="#FFFFFF" />
          <rect x="196" y="452" width="108" height="7" fill="#FFFFFF" />
          <rect x="204" y="410" width="92" height="43" fill="#663840" />
          <rect x="243" y="420" width="14" height="22" fill="#FFFFFF" />
          <rect x="245" y="422" width="10" height="18" fill="#22344F" />
          <rect x="198" y="402" width="104" height="9" fill="#FFFFFF" />
          <rect x="212" y="336" width="76" height="66" fill="#E9EDF3" />
          <rect x="212" y="336" width="7" height="66" fill="#FFFFFF" />
          <rect x="281" y="336" width="7" height="66" fill="#FFFFFF" />
          <circle cx="250" cy="369" r="17" fill="#FFF3D6" />
          <ClockHands cx={250} cy={369} r={17} />
          <rect x="206" y="329" width="88" height="7" fill="#FFFFFF" />
          <line x1="209" y1="324" x2="291" y2="324" stroke="#E9EDF3" strokeWidth="8" strokeDasharray="2 3" />
          <rect x="207" y="317" width="86" height="3" fill="#FFFFFF" />
          <rect x="222" y="304" width="56" height="13" fill="#E9EDF3" />
          <rect x="246" y="307" width="8" height="7" fill="#22344F" />
          <rect x="218" y="300" width="64" height="5" fill="#FFFFFF" />
          <rect x="222" y="254" width="56" height="46" fill="#E9EDF3" />
          <path d="M227 296 V266 a5.5 5.5 0 0 1 11 0 V296 Z M244.5 296 V266 a5.5 5.5 0 0 1 11 0 V296 Z M262 296 V266 a5.5 5.5 0 0 1 11 0 V296 Z" fill="#22344F" />
          <rect x="217" y="248" width="66" height="6" fill="#FFFFFF" />
          <path d="M220 248 C 220 232 238 226 250 222 C 262 226 280 232 280 248 Z" fill="#4A4658" />
          <path d="M225 242 C 232 232 243 227 250 225 C 257 227 268 232 275 242 C 264 236 236 236 225 242 Z" fill="#FFFFFF" />
          <rect x="239" y="204" width="22" height="19" fill="#E9EDF3" />
          <circle cx="250" cy="213" r="5" fill="#FFF3D6" />
          <rect x="236" y="201" width="28" height="4" fill="#FFFFFF" />
          <path d="M239 201 C 239 192 246 188 250 185 C 254 188 261 192 261 201 Z" fill="#4A4658" />
          <polygon points="246.5,188 250,110 253.5,188" fill="#4A4658" />
          <circle cx="250" cy="106" r="4" fill="#4A4658" />
          <line x1="250" y1="110" x2="250" y2="70" stroke="#4A4658" strokeWidth="2.5" />
          <path d="M236 82 H264 M258 78 L265 82 L258 86" stroke="#4A4658" strokeWidth="2" fill="none" />
        </g>
        <path
          d="M120 580 C 220 548 320 556 400 560 C 500 556 590 548 690 580 L690 700 L120 700 Z"
          fill="#E8EEF6"
        />
        <path d="M120 610 C 260 590 540 590 690 610 L690 700 L120 700 Z" fill="#FFFFFF" />
      </g>
    </svg>
  )
}

/** Drawn over the snow: the glass's shine and rim, and the wooden base. */
export function GlobeFront() {
  return (
    <svg className="wi-layer" viewBox={VIEW} aria-hidden="true" focusable="false">
      <path
        d="M210 230 C 250 180 310 150 370 142"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="10"
        strokeLinecap="round"
        opacity="0.18"
      />
      <circle cx="400" cy="400" r="270" fill="none" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="2" />
      <ellipse cx="400" cy="776" rx="270" ry="8" fill="#000000" opacity="0.3" />
      <path d="M180 650 L620 650 L660 770 L140 770 Z" fill="#6B3E2A" />
      <rect x="150" y="640" width="500" height="22" rx="6" fill="#8A5236" />
      <rect x="140" y="756" width="520" height="18" rx="5" fill="#5A3322" />
      <rect x="330" y="694" width="140" height="30" rx="4" fill="#C8A060" />
      <text
        x="400"
        y="715"
        textAnchor="middle"
        fontFamily="Dosis, sans-serif"
        fontWeight="700"
        fontSize="16"
        letterSpacing="2"
        fill="#4A2A1C"
      >
        HANOVER
      </text>
    </svg>
  )
}

function BakerWindows() {
  const [lit, setLit] = useState(INITIAL_LIT)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer: number
    const schedule = () => {
      timer = window.setTimeout(() => {
        setLit((current) => {
          const flip = nextWindowToggle(current, Math.random)
          return current.map((on, i) => (i === flip ? !on : on))
        })
        schedule()
      }, nextWindowWait(Math.random))
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <g>
      {BAKER_WINDOWS.map((w, i) =>
        w.y === 550 ? (
          <path
            key={i}
            className="wi-baker-window"
            data-lit={lit[i] || undefined}
            d={`M${w.x} ${w.y + 24} V${w.y + 7} a7 7 0 0 1 14 0 V${w.y + 24} Z`}
          />
        ) : (
          <rect
            key={i}
            className="wi-baker-window"
            data-lit={lit[i] || undefined}
            x={w.x}
            y={w.y}
            width="14"
            height="24"
            rx="2"
          />
        ),
      )}
    </g>
  )
}

function ClockHands({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let interval: number | undefined
    const timeout = window.setTimeout(() => {
      setNow(new Date())
      interval = window.setInterval(() => setNow(new Date()), 60_000)
    }, 60_000 - (Date.now() % 60_000))
    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [])

  const { hour, minute } = globeClockAngles(now)
  return (
    <g transform={`translate(${cx} ${cy})`} strokeLinecap="round">
      <line transform={`rotate(${hour})`} y1={2} y2={-r * 0.5} stroke="#2B2F35" strokeWidth={3.5} />
      <line transform={`rotate(${minute})`} y1={2} y2={-r * 0.78} stroke="#2B2F35" strokeWidth={2.5} />
      <circle r={2} fill="#2B2F35" />
    </g>
  )
}

/** One swag of string lights, 740 units wide; the row repeats it across the wall. */
function Swag({
  colors,
  pops,
  onBulb,
}: {
  colors: number[]
  pops: number[]
  onBulb: (index: number) => void
}) {
  return (
    <svg className="wi-swag" viewBox="0 0 740 120" aria-hidden="true" focusable="false">
      <path d="M0 24 Q 370 128 740 24" fill="none" stroke="#0E1424" strokeWidth="2" />
      {colors.map((c, i) => {
        const t = (i + 1) / (colors.length + 1)
        const x = 2 * t * (1 - t) * 370 + t * t * 740
        const y = (1 - t) * (1 - t) * 24 + 2 * t * (1 - t) * 128 + t * t * 24
        const color = BULB_COLORS[c]
        return (
          <g key={`${i}-${pops[i]}`} className="wi-bulb" data-popped={pops[i] > 0 || undefined} onClick={() => onBulb(i)}>
            <circle cx={x} cy={y + 8} r="18" fill="transparent" />
            <circle cx={x} cy={y + 8} r="14" fill={color} opacity="0.18" />
            <rect x={x - 2.5} y={y - 1} width="5" height="5" fill="#11182A" />
            <ellipse className="wi-bulb-glass" cx={x} cy={y + 9} rx="4.5" ry="6.5" fill={color} />
          </g>
        )
      })}
    </svg>
  )
}

/** The strand across the top of the wall. Click a bulb to change its colour. */
export function StringLights() {
  const [bulbs, setBulbs] = useState(startingBulbs)
  const [pops, setPops] = useState(() => startingBulbs().map(() => 0))
  const press = (index: number) => {
    setBulbs((current) => cycleBulb(current, index))
    setPops((current) => current.map((n, i) => (i === index ? n + 1 : n)))
  }
  return (
    <div className="wi-lights">
      {Array.from({ length: SWAGS }, (_, swag) => {
        const from = swag * BULBS_PER_SWAG
        return (
          <Swag
            key={swag}
            colors={bulbs.slice(from, from + BULBS_PER_SWAG)}
            pops={pops.slice(from, from + BULBS_PER_SWAG)}
            onBulb={(i) => press(from + i)}
          />
        )
      })}
    </div>
  )
}

/** A record player and a mug on the shelf under the copy. The coffee steams when Home opens and goes cold over half an hour. */
export function ShelfThings() {
  return (
    <>
      <RecordPlayer />
      <svg className="wi-mug" viewBox="0 -28 110 106" aria-hidden="true" focusable="false">
        <g className="wi-steam-all">
          <path className="wi-steam" d="M28 -2 C 22 -8 34 -12 28 -20" />
          <path className="wi-steam wi-steam-2" d="M42 -4 C 36 -10 48 -15 42 -24" />
          <path className="wi-steam wi-steam-3" d="M56 -2 C 50 -8 62 -12 56 -20" />
        </g>
        <path d="M82 18 C 108 18 108 56 80 56" fill="none" stroke="#2F5FB5" strokeWidth="9" />
        <rect x="0" y="0" width="84" height="78" rx="12" fill="#2F5FB5" />
        <rect x="0" y="0" width="84" height="12" rx="6" fill="#4B7AD0" />
      </svg>
    </>
  )
}
