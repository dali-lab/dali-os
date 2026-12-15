/*
 * Snow for the Winterim scene: the globe's in the art's 760×900 drawing units, the window's in
 * units of its glass (652 across, however tall the window is). Everything here is plain
 * state and pure steps, so the canvas loop only draws what these functions return.
 */

export const GLOBE = { cx: 400, cy: 400, r: 262 }

const PILE_LEFT = 195
const PILE_RIGHT = 605
const PILE_BINS = 20
const PILE_BIN_W = (PILE_RIGHT - PILE_LEFT) / PILE_BINS
export const PILE_MAX = 14
const PILE_GAIN = 0.22
const PILE_START = 2.5

const GRAVITY = 10
const DRAG = 0.6
const INERTIA = 0.9
const SETTLE_SPEED = 45
const IDLE_AIRBORNE = 16
const MAX_FLAKES = 240

export type Flake = { x: number; y: number; vx: number; vy: number; r: number; phase: number }

export type GlobeSnow = { flakes: Flake[]; pile: number[]; t: number; spawnDebt: number }

export type Vec = { x: number; y: number }

/** The top of the mound the snow lands on, before any settled snow. */
export function groundY(x: number): number {
  return 558 + Math.max(0, Math.abs(x - GLOBE.cx) - 220) * 0.25
}

function pileBin(x: number): number {
  return Math.min(PILE_BINS - 1, Math.max(0, Math.floor((x - PILE_LEFT) / PILE_BIN_W)))
}

export function pileHeightAt(snow: GlobeSnow, x: number): number {
  if (x < PILE_LEFT || x > PILE_RIGHT) return 0
  return snow.pile[pileBin(x)]
}

/** The pile's top edge, left to right, for drawing. */
export function pileOutline(snow: GlobeSnow): Vec[] {
  return snow.pile.map((h, i) => {
    const x = PILE_LEFT + (i + 0.5) * PILE_BIN_W
    return { x, y: groundY(x) - h }
  })
}

function insideGlobe(rand: () => number, top: number): Vec {
  for (;;) {
    const x = GLOBE.cx - GLOBE.r + rand() * GLOBE.r * 2
    const y = GLOBE.cy - GLOBE.r + rand() * (top - (GLOBE.cy - GLOBE.r))
    if (Math.hypot(x - GLOBE.cx, y - GLOBE.cy) < GLOBE.r - 6) return { x, y }
  }
}

function flake(rand: () => number, at: Vec, v: Vec = { x: 0, y: 4 + rand() * 6 }): Flake {
  return { x: at.x, y: at.y, vx: v.x, vy: v.y, r: 1.6 + rand() * 1.8, phase: rand() * Math.PI * 2 }
}

/** A globe that has just been set down: snow still hanging in the glass and a little on the ground. */
export function createGlobeSnow(rand: () => number, count = 70): GlobeSnow {
  return {
    flakes: Array.from({ length: count }, () => flake(rand, insideGlobe(rand, 540))),
    pile: Array.from({ length: PILE_BINS }, () => PILE_START),
    t: 0,
    spawnDebt: 0,
  }
}

function keepInside(f: Flake) {
  const dx = f.x - GLOBE.cx
  const dy = f.y - GLOBE.cy
  const d = Math.hypot(dx, dy)
  const limit = GLOBE.r - f.r
  if (d <= limit) return
  const nx = dx / d
  const ny = dy / d
  f.x = GLOBE.cx + nx * limit
  f.y = GLOBE.cy + ny * limit
  const outward = f.vx * nx + f.vy * ny
  if (outward > 0) {
    f.vx -= 1.3 * outward * nx
    f.vy -= 1.3 * outward * ny
  }
}

/**
 * Advances the globe's snow by `dt` seconds. `accel` is how hard the globe itself is being moved
 * (units/s²); the water carries the flakes the other way, so shaking the globe swirls them.
 */
export function stepGlobeSnow(snow: GlobeSnow, dt: number, accel: Vec, rand: () => number): GlobeSnow {
  const t = snow.t + dt
  const pile = snow.pile.slice()
  const drag = Math.exp(-DRAG * dt)
  const flakes: Flake[] = []

  for (const f of snow.flakes) {
    const next = { ...f }
    next.vx = (next.vx - accel.x * INERTIA * dt) * drag
    next.vy = (next.vy + (GRAVITY - accel.y * INERTIA) * dt) * drag
    next.x += (next.vx + Math.sin(t * 0.8 + next.phase) * 5) * dt
    next.y += next.vy * dt
    keepInside(next)

    const floor = groundY(next.x) - pileHeightAt({ ...snow, pile }, next.x)
    if (next.y >= floor && next.vy >= 0) {
      if (Math.hypot(next.vx, next.vy) < SETTLE_SPEED) {
        if (next.x >= PILE_LEFT && next.x <= PILE_RIGHT) {
          const bin = pileBin(next.x)
          pile[bin] = Math.min(PILE_MAX, pile[bin] + PILE_GAIN)
        }
        continue
      }
      next.y = floor
      next.vy *= -0.3
    }
    flakes.push(next)
  }

  let spawnDebt = snow.spawnDebt
  if (flakes.length < IDLE_AIRBORNE) spawnDebt += dt * 0.7
  while (spawnDebt >= 1) {
    spawnDebt -= 1
    flakes.push(flake(rand, insideGlobe(rand, GLOBE.cy - GLOBE.r * 0.55)))
  }

  return { flakes, pile, t, spawnDebt }
}

/**
 * Lifts `strength` (0–1) of the settled snow back into the water, thrown upward. Shaking the
 * globe calls this a little every frame; a tap calls it once.
 */
export function stirGlobeSnow(snow: GlobeSnow, strength: number, rand: () => number): GlobeSnow {
  const s = Math.min(1, Math.max(0, strength))
  const flakes = snow.flakes.slice()
  const pile = snow.pile.map((h, i) => {
    const lifted = h * s
    const count = Math.round(lifted / PILE_GAIN)
    const x0 = PILE_LEFT + i * PILE_BIN_W
    for (let n = 0; n < count && flakes.length < MAX_FLAKES; n++) {
      const x = x0 + rand() * PILE_BIN_W
      flakes.push(
        flake(rand, { x, y: groundY(x) - h * rand() }, { x: (rand() - 0.5) * 160 * s, y: -(60 + rand() * 140) * s }),
      )
    }
    return h - lifted
  })
  return { ...snow, flakes, pile }
}

export type Bounds = { w: number; h: number }

export function createOutsideSnow(rand: () => number, bounds: Bounds, count = 46): Flake[] {
  return Array.from({ length: count }, () =>
    flake(rand, { x: rand() * bounds.w, y: rand() * bounds.h }, { x: -4, y: 16 + rand() * 18 }),
  )
}

/** Outside the window the snow just falls, drifting a little, and wraps back to the top of the glass. */
export function stepOutsideSnow(flakes: Flake[], dt: number, t: number, bounds: Bounds): Flake[] {
  return flakes.map((f) => {
    let x = f.x + (f.vx + Math.sin(t * 0.5 + f.phase) * 7) * dt
    let y = f.y + f.vy * dt
    if (y > bounds.h) y %= bounds.h
    if (x < 0) x += bounds.w
    if (x > bounds.w) x -= bounds.w
    return { ...f, x, y }
  })
}

/* ---------- The globe being picked up and shaken ---------- */

export type GlobeBody = { x: number; y: number; vx: number; vy: number; held: Vec | null }

const REST_STIFFNESS = 90
const REST_DAMPING = 7
const HOLD_STIFFNESS = 700
const HOLD_DAMPING = 45
export const GLOBE_REACH = { x: 70, y: 36 }

export function restingGlobe(): GlobeBody {
  return { x: 0, y: 0, vx: 0, vy: 0, held: null }
}

/** Springs the globe toward where it is held, or back to rest, and reports its acceleration. */
export function stepGlobeBody(body: GlobeBody, dt: number): { body: GlobeBody; accel: Vec } {
  const target = body.held ?? { x: 0, y: 0 }
  const k = body.held ? HOLD_STIFFNESS : REST_STIFFNESS
  const c = body.held ? HOLD_DAMPING : REST_DAMPING
  const ax = k * (target.x - body.x) - c * body.vx
  const ay = k * (target.y - body.y) - c * body.vy
  const vx = body.vx + ax * dt
  const vy = body.vy + ay * dt
  return {
    body: { ...body, vx, vy, x: body.x + vx * dt, y: body.y + vy * dt },
    accel: { x: ax, y: ay },
  }
}

const FAST_HAND = 2400
const FAST_REACH = 0.7

/**
 * Where a drag of (dx, dy) units holds the globe: it follows the hand, but only so far, and a
 * fast hand (`speed`, units/s) swings it further than a slow one.
 */
export function holdAt(dx: number, dy: number, speed = 0): Vec {
  const boost = 1 + FAST_REACH * Math.min(1, speed / FAST_HAND)
  const clamp = (v: number, max: number) => max * boost * Math.tanh(v / (max * boost))
  return { x: clamp(dx, GLOBE_REACH.x), y: clamp(dy, GLOBE_REACH.y) }
}

const STIR_FROM = 1500
const STIR_FULL = 16000

/**
 * How much settled snow a shake lifts per second, from how hard the globe is accelerating. A
 * gentle rock barely stirs it; a hard shake lifts it fast, more than in proportion.
 */
export function shakeStrength(accel: number): number {
  if (accel <= STIR_FROM) return 0
  const x = Math.min(1, (accel - STIR_FROM) / (STIR_FULL - STIR_FROM))
  return 4 * x ** 1.6
}

/** A quick knock for a tap or a key press: the globe rocks and settles on its own. */
export function knockGlobe(body: GlobeBody, direction: 1 | -1): GlobeBody {
  return { ...body, vx: body.vx + 520 * direction }
}

/** The globe leans into the way it is moved. */
export function globeTilt(body: GlobeBody): number {
  return Math.max(-12, Math.min(12, body.x * 0.14))
}

export function isGlobeSettled(body: GlobeBody): boolean {
  return !body.held && Math.abs(body.x) < 0.05 && Math.abs(body.y) < 0.05 && Math.hypot(body.vx, body.vy) < 0.5
}
