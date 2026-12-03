export const BULB_COLORS = ['#F6C46A', '#FF8B81', '#B1CCF6', '#A2D483', '#E68FBE'] as const

const STARTING_PATTERN = [0, 1, 0, 2, 0, 3]

export const BULBS_PER_SWAG = 11
export const SWAGS = 6

/** The strand as it is hung: mostly warm gold, with coral, blue and green between. */
export function startingBulbs(): number[] {
  return Array.from({ length: BULBS_PER_SWAG * SWAGS }, (_, i) => STARTING_PATTERN[i % STARTING_PATTERN.length])
}

/** Clicking a bulb moves it to the next colour, and round again. */
export function cycleBulb(bulbs: readonly number[], index: number): number[] {
  return bulbs.map((color, i) => (i === index ? (color + 1) % BULB_COLORS.length : color))
}
