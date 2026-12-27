export const REACTION_FRAME_MS = 140;

export function reactionFrameIndex(elapsed: number, frameCount: number): number {
  if (frameCount <= 0) return 0;
  return Math.max(0, Math.floor(elapsed / REACTION_FRAME_MS)) % frameCount;
}
