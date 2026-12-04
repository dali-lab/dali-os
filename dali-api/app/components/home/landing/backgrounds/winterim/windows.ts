/** Baker's front windows inside the globe, in the building's own drawing units. */
export const BAKER_WINDOWS = [50, 86, 122, 158, 328, 364, 400, 436].flatMap((x) =>
  [550, 596].map((y) => ({ x, y })),
)

export const INITIAL_LIT: readonly boolean[] = BAKER_WINDOWS.map(
  (_, i) => ![5, 2, 12, 9].includes(i),
)

const MIN_LIT = 9
const MAX_LIT = 15
const MIN_WAIT_MS = 20_000
const MAX_WAIT_MS = 60_000

/** Which window flips next: any one, unless the building would get too dark or too bright. */
export function nextWindowToggle(lit: readonly boolean[], rand: () => number): number {
  const count = lit.filter(Boolean).length
  const want = count <= MIN_LIT ? false : count >= MAX_LIT ? true : null
  const candidates = lit.flatMap((on, i) => (want === null || on === want ? [i] : []))
  return candidates[Math.floor(rand() * candidates.length) % candidates.length]
}

export function nextWindowWait(rand: () => number): number {
  return MIN_WAIT_MS + rand() * (MAX_WAIT_MS - MIN_WAIT_MS)
}
