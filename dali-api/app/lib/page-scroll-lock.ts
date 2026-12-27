let locks = 0;
let overflowBefore = "";

/** Stops the page behind from scrolling until every caller has run the function it got back. */
export function lockPageScroll(): () => void {
  if (locks++ === 0) {
    overflowBefore = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--locks === 0) document.body.style.overflow = overflowBefore;
  };
}
