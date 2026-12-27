export type BakerScene = {
  night: boolean
  hour: number
  minute: number
  /** "Tuesday 4:10 PM", Hanover time. */
  label: string
}

const HANOVER = { lat: 43.7022, lon: -72.2896, timeZone: 'America/New_York' }

// Built from parts and joined with plain spaces: Node and browsers disagree on the
// space before AM/PM, which would break hydration.
const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: HANOVER.timeZone,
  weekday: 'long',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

export function bakerScene(date: Date): BakerScene {
  const parts = PARTS.formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  const hour12 = Number(get('hour'))
  const pm = get('dayPeriod').toUpperCase() === 'PM'
  const minute = Number(get('minute'))
  return {
    night: isNightInHanover(date),
    hour: (hour12 % 12) + (pm ? 12 : 0),
    minute,
    label: `${get('weekday')} ${hour12}:${get('minute')} ${pm ? 'PM' : 'AM'}`,
  }
}

/** Dark from the end of civil dusk to the start of civil dawn in Hanover. */
export function isNightInHanover(date: Date): boolean {
  return minutesInsideDaylight(date) <= 0
}

const FADE_BEFORE_NIGHT = 15
const FADE_INTO_NIGHT = 35

/** 0 in daylight, 1 at night, easing between them around civil dusk and dawn. */
export function darknessInHanover(date: Date): number {
  const progress = (FADE_BEFORE_NIGHT - minutesInsideDaylight(date)) / (FADE_BEFORE_NIGHT + FADE_INTO_NIGHT)
  return Math.round(Math.min(1, Math.max(0, progress)) * 1000) / 1000
}

/** Minutes to the nearer of civil dawn and dusk, negative while it is dark (NOAA solar approximation). */
function minutesInsideDaylight(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1)
  const dayOfYear = Math.floor((date.getTime() - start) / 86_400_000) + 1
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1)
  const eqTime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g)
  const rad = Math.PI / 180
  const lat = HANOVER.lat * rad
  const civilZenith = 96 * rad
  const hourAngle =
    Math.acos(Math.cos(civilZenith) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl)) / rad
  const dawn = 720 - 4 * (HANOVER.lon + hourAngle) - eqTime
  const dusk = 720 - 4 * (HANOVER.lon - hourAngle) - eqTime
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  // Hanover's dusk falls after midnight UTC, so the evening wraps past 1440.
  const afterMidnight = minutes + 1440
  const inside = (m: number) => Math.min(m - dawn, dusk - m)
  return Math.max(inside(minutes), inside(afterMidnight))
}
