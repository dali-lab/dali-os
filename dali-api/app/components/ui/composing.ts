/** Whether a key press belongs to an input method (Japanese, Chinese, Korean): Enter then accepts the word. Safari only says so with keyCode 229. */
export function isComposing(e: { keyCode: number; isComposing?: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return Boolean(e.nativeEvent?.isComposing ?? e.isComposing) || e.keyCode === 229;
}
