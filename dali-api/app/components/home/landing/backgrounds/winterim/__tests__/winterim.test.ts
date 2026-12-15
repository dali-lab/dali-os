import { describe, expect, it } from 'vitest'
import { globeClockAngles } from '../clock'
import {
  createGlobeSnow,
  createOutsideSnow,
  GLOBE,
  GLOBE_REACH,
  globeTilt,
  groundY,
  holdAt,
  isGlobeSettled,
  knockGlobe,
  PILE_MAX,
  restingGlobe,
  shakeStrength,
  stepGlobeBody,
  stepGlobeSnow,
  stepOutsideSnow,
  stirGlobeSnow,
  type GlobeSnow,
} from '../snow'
import { BULB_COLORS, BULBS_PER_SWAG, cycleBulb, startingBulbs, SWAGS } from '../lights'
import { nextTrack, TRACKS } from '../tracks'
import { nextWalk, nextWalkWait } from '../walkers'
import { BAKER_WINDOWS, INITIAL_LIT, nextWindowToggle, nextWindowWait } from '../windows'

function seeded(seed = 1) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

const still = { x: 0, y: 0 }
const total = (snow: GlobeSnow) => snow.pile.reduce((a, b) => a + b, 0)

function run(snow: GlobeSnow, seconds: number, rand: () => number) {
  let s = snow
  for (let i = 0; i < seconds * 30; i++) s = stepGlobeSnow(s, 1 / 30, still, rand)
  return s
}

describe('globe clock', () => {
  it('shows Hanover time in winter (UTC-5)', () => {
    // 21:15 UTC on Nov 28 is 4:15 PM in Hanover.
    expect(globeClockAngles(new Date('2026-11-28T21:15:30Z'))).toEqual({ hour: 4 * 30 + 15 / 2, minute: 15 * 6 })
  })

  it('shows Hanover time in summer (UTC-4)', () => {
    expect(globeClockAngles(new Date('2026-07-01T16:00:00Z')).hour).toBe(0)
  })

  it('puts midnight at 12', () => {
    expect(globeClockAngles(new Date('2026-12-01T05:00:00Z'))).toEqual({ hour: 0, minute: 0 })
  })
})

describe('Baker windows', () => {
  it('starts mostly lit', () => {
    expect(INITIAL_LIT).toHaveLength(BAKER_WINDOWS.length)
    expect(INITIAL_LIT.filter(Boolean)).toHaveLength(12)
  })

  it('flips any window while the count is in range', () => {
    const picks = new Set(Array.from({ length: 200 }, (_, i) => nextWindowToggle(INITIAL_LIT, () => (i + 0.5) / 200)))
    expect(picks.size).toBe(BAKER_WINDOWS.length)
  })

  it('only lights windows when the building is getting dark', () => {
    const dark = BAKER_WINDOWS.map((_, i) => i < 9)
    for (let i = 0; i < 50; i++) expect(dark[nextWindowToggle(dark, () => i / 50)]).toBe(false)
  })

  it('only turns windows off when nearly all are lit', () => {
    const bright = BAKER_WINDOWS.map((_, i) => i !== 0)
    for (let i = 0; i < 50; i++) expect(bright[nextWindowToggle(bright, () => i / 50)]).toBe(true)
  })

  it('waits between 20 seconds and a minute', () => {
    expect(nextWindowWait(() => 0)).toBe(20_000)
    expect(nextWindowWait(() => 0.999)).toBeLessThan(60_000)
  })
})

describe('globe snow', () => {
  it('falls softly and stays inside the glass', () => {
    const rand = seeded(3)
    let snow = createGlobeSnow(rand)
    for (let i = 0; i < 300; i++) {
      snow = stepGlobeSnow(snow, 1 / 30, still, rand)
      for (const f of snow.flakes) {
        expect(Math.hypot(f.x - GLOBE.cx, f.y - GLOBE.cy)).toBeLessThanOrEqual(GLOBE.r)
        expect(f.vy).toBeLessThan(20)
      }
    }
  })

  it('piles up on the ground as it settles', () => {
    const rand = seeded(4)
    const start = createGlobeSnow(rand)
    const later = run(start, 60, rand)
    expect(total(later)).toBeGreaterThan(total(start))
    for (const h of later.pile) expect(h).toBeLessThanOrEqual(PILE_MAX)
  })

  it('keeps a few flakes falling once the shaken snow has settled', () => {
    const rand = seeded(5)
    const settled = run(createGlobeSnow(rand), 240, rand)
    expect(settled.flakes.length).toBeGreaterThan(4)
    expect(settled.flakes.length).toBeLessThan(30)
  })

  it('never lets the pile grow past its cap', () => {
    const rand = seeded(6)
    const snow = run({ ...createGlobeSnow(rand), pile: createGlobeSnow(rand).pile.map(() => PILE_MAX) }, 30, rand)
    for (const h of snow.pile) expect(h).toBe(PILE_MAX)
  })

  it('stirring lifts the pile back into the water, moving upward', () => {
    const rand = seeded(7)
    const snow = createGlobeSnow(rand, 0)
    const stirred = stirGlobeSnow(snow, 1, rand)
    expect(total(stirred)).toBe(0)
    expect(stirred.flakes.length).toBeGreaterThan(100)
    for (const f of stirred.flakes) {
      expect(f.vy).toBeLessThan(0)
      expect(f.y).toBeLessThanOrEqual(groundY(f.x))
    }
  })

  it('stirring gently lifts only part of the pile', () => {
    const rand = seeded(8)
    const snow = createGlobeSnow(rand, 0)
    const stirred = stirGlobeSnow(snow, 0.25, rand)
    expect(total(stirred)).toBeCloseTo(total(snow) * 0.75)
  })

  it('moving the globe pushes the flakes the other way', () => {
    const rand = seeded(9)
    const snow = createGlobeSnow(rand, 30)
    const pushed = stepGlobeSnow(snow, 1 / 30, { x: 3000, y: 0 }, rand)
    const meanVx = pushed.flakes.reduce((a, f) => a + f.vx, 0) / pushed.flakes.length
    expect(meanVx).toBeLessThan(-50)
  })
})

describe('outside snow', () => {
  const glass = { w: 652, h: 640 }

  it('falls and wraps within the window glass', () => {
    const rand = seeded(10)
    let flakes = createOutsideSnow(rand, glass)
    const startY = flakes.map((f) => f.y)
    for (let i = 0; i < 900; i++) flakes = stepOutsideSnow(flakes, 1 / 30, i / 30, glass)
    for (const f of flakes) {
      expect(f.x).toBeGreaterThanOrEqual(0)
      expect(f.x).toBeLessThanOrEqual(glass.w)
      expect(f.y).toBeGreaterThanOrEqual(0)
      expect(f.y).toBeLessThanOrEqual(glass.h)
    }
    expect(flakes.map((f) => f.y)).not.toEqual(startY)
  })

  it('keeps flakes on the glass when the window gets shorter', () => {
    const rand = seeded(11)
    const shorter = { w: 652, h: 300 }
    const flakes = stepOutsideSnow(createOutsideSnow(rand, glass), 1 / 30, 0, shorter)
    for (const f of flakes) expect(f.y).toBeLessThanOrEqual(shorter.h)
  })
})

describe('globe body', () => {
  function settle(body = restingGlobe(), seconds = 6) {
    let b = body
    for (let i = 0; i < seconds * 60; i++) b = stepGlobeBody(b, 1 / 60).body
    return b
  }

  it('rests until something moves it', () => {
    expect(isGlobeSettled(restingGlobe())).toBe(true)
    expect(stepGlobeBody(restingGlobe(), 1 / 60).accel).toEqual({ x: 0, y: 0 })
  })

  it('follows a held drag, but only so far', () => {
    expect(holdAt(10, 0).x).toBeCloseTo(10, 0)
    expect(holdAt(10_000, -10_000).x).toBeLessThanOrEqual(GLOBE_REACH.x)
    expect(holdAt(10_000, -10_000).y).toBeGreaterThanOrEqual(-GLOBE_REACH.y)
    const held = settle({ ...restingGlobe(), held: holdAt(40, 0) }, 1)
    expect(held.x).toBeCloseTo(holdAt(40, 0).x, 0)
  })

  it('rocks after a knock and settles back on its own', () => {
    const knocked = knockGlobe(restingGlobe(), 1)
    let b = knocked
    let crossed = false
    for (let i = 0; i < 120; i++) {
      const prev = b.x
      b = stepGlobeBody(b, 1 / 60).body
      if (prev > 0 && b.x < 0) crossed = true
    }
    expect(crossed).toBe(true)
    expect(isGlobeSettled(settle(knocked))).toBe(true)
  })

  it('springs back when let go', () => {
    const released = { ...settle({ ...restingGlobe(), held: holdAt(60, 20) }, 1), held: null }
    expect(isGlobeSettled(settle(released))).toBe(true)
  })

  it('leans into the way it is moved, within limits', () => {
    expect(globeTilt({ ...restingGlobe(), x: 20 })).toBeGreaterThan(0)
    expect(globeTilt({ ...restingGlobe(), x: -1000 })).toBe(-12)
  })
})

describe('shaking harder', () => {
  it('swings the globe further when the hand moves fast', () => {
    const slow = holdAt(500, 0, 0).x
    const fast = holdAt(500, 0, 5000).x
    expect(fast).toBeGreaterThan(slow * 1.5)
    expect(holdAt(10_000, 0, 1_000_000).x).toBeLessThanOrEqual(GLOBE_REACH.x * 1.7)
  })

  it('leaves the snow alone for a gentle rock', () => {
    expect(shakeStrength(0)).toBe(0)
    expect(shakeStrength(1500)).toBe(0)
  })

  it('lifts snow faster than in proportion as the shake gets harder', () => {
    const soft = shakeStrength(4000)
    const hard = shakeStrength(12000)
    expect(soft).toBeGreaterThan(0)
    expect(hard / soft).toBeGreaterThan(12000 / 4000)
    expect(shakeStrength(1e9)).toBe(4)
  })
})

describe('walkers outside', () => {
  it('sends someone past soon after Home opens, then every few minutes', () => {
    expect(nextWalkWait(() => 0, true)).toBe(15_000)
    expect(nextWalkWait(() => 0.999, true)).toBeLessThan(35_000)
    expect(nextWalkWait(() => 0, false)).toBe(120_000)
    expect(nextWalkWait(() => 0.999, false)).toBeLessThan(300_000)
  })

  it('is mostly someone walking, sometimes with a sled or a dog, either way across', () => {
    const rand = seeded(12)
    const walks = Array.from({ length: 100 }, (_, i) => nextWalk(rand, i))
    const kinds = walks.map((w) => w.kind)
    expect(new Set(kinds)).toEqual(new Set(['walker', 'sled', 'dog']))
    expect(kinds.filter((k) => k === 'walker').length).toBeGreaterThan(30)
    expect(new Set(walks.map((w) => w.direction))).toEqual(new Set([1, -1]))
  })
})

describe('string lights', () => {
  it('starts mostly gold, with other colours between', () => {
    const bulbs = startingBulbs()
    expect(bulbs).toHaveLength(BULBS_PER_SWAG * SWAGS)
    expect(bulbs.filter((c) => c === 0).length).toBeGreaterThan(bulbs.length / 3)
    expect(new Set(bulbs).size).toBeGreaterThan(2)
  })

  it('moves only the clicked bulb to the next colour, and round again', () => {
    const bulbs = startingBulbs()
    let next = cycleBulb(bulbs, 4)
    expect(next[4]).toBe((bulbs[4] + 1) % BULB_COLORS.length)
    expect(next.filter((c, i) => c !== bulbs[i])).toHaveLength(1)
    for (let n = 1; n < BULB_COLORS.length; n++) next = cycleBulb(next, 4)
    expect(next).toEqual(bulbs)
  })
})

describe('records', () => {
  it('links every recording to the page that shows it is public domain', () => {
    for (const track of TRACKS) {
      expect(track.src).toMatch(/\.mp3/)
      expect(track.source).toMatch(/^https:\/\/(commons\.wikimedia\.org\/wiki\/File:|www\.loc\.gov\/item\/jukebox-)/)
    }
  })

  it('plays round in order', () => {
    expect(TRACKS.map((_, i) => nextTrack(i))).toEqual([...TRACKS.keys()].map((i) => (i + 1) % TRACKS.length))
    expect(nextTrack(TRACKS.length - 1)).toBe(0)
  })
})
