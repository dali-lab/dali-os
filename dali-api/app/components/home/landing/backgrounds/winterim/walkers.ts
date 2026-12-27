export type WalkerKind = 'walker' | 'sled' | 'dog'

export type Walk = { kind: WalkerKind; direction: 1 | -1; id: number }

const KINDS: WalkerKind[] = ['walker', 'walker', 'sled', 'dog']

const FIRST_WAIT_MS = [15_000, 35_000] as const
const WAIT_MS = [120_000, 300_000] as const
export const WALK_MS = 26_000

/** Someone crossing the hill outside: usually just walking, sometimes pulling a sled or with a dog. */
export function nextWalk(rand: () => number, id: number): Walk {
  return {
    kind: KINDS[Math.floor(rand() * KINDS.length) % KINDS.length],
    direction: rand() < 0.5 ? 1 : -1,
    id,
  }
}

/** The first walk comes soon after Home opens, so people see one; after that, every few minutes. */
export function nextWalkWait(rand: () => number, first: boolean): number {
  const [min, max] = first ? FIRST_WAIT_MS : WAIT_MS
  return min + rand() * (max - min)
}
