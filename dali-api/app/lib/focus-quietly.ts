/** Puts focus on a container, so the next Tab starts there, without a ring or a scroll. */
export function focusQuietly(el: HTMLElement | null | undefined) {
  if (!el?.isConnected) return;
  if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
  el.style.outline = "none";
  el.focus({ preventScroll: true });
}
