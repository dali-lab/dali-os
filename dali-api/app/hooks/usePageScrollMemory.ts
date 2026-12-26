import { useContext, useLayoutEffect } from "react";
import { UNSAFE_DataRouterStateContext, useLocation, useNavigationType } from "react-router";
import { isPageScroll, pageScrollY, scrollPageTo } from "~/drive/lib/page-scroll";

function savedScroll(key: string): number | null {
  try {
    const saved = window.sessionStorage.getItem(key);
    return saved === null ? null : parseInt(saved, 10) || 0;
  } catch {
    return null;
  }
}

function hashTarget(hash: string): Element | null {
  try {
    return hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
  } catch {
    return null;
  }
}

/**
 * Remembers how far down each history entry was, and goes back there. A layout
 * effect with no save in its cleanup: ScrollRestoration, which only knows the
 * window, has already moved the page by then.
 */
export function usePageScrollMemory() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const keepsScroll = useContext(UNSAFE_DataRouterStateContext)?.preventScrollReset === true;

  useLayoutEffect(() => {
    const key = `dali:scroll:${location.key}`;
    const record = () => {
      try {
        window.sessionStorage.setItem(key, String(pageScrollY()));
      } catch {
        // Storage is off or full.
      }
    };
    let raf = 0;
    if (navigationType === "REPLACE" || (navigationType === "PUSH" && keepsScroll)) record();
    else {
      const saved = savedScroll(key);
      raf = window.requestAnimationFrame(() => {
        const target = saved === null ? hashTarget(location.hash) : null;
        // The browser scrolled before the page bar reported its height, so do it again.
        if (target) target.scrollIntoView();
        else scrollPageTo(saved ?? 0);
      });
    }
    const onScroll = (event: Event) => {
      if (isPageScroll(event)) record();
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key, navigationType]);
}
