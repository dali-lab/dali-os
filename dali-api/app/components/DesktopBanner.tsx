import { Notice } from "~/components/ui/Notice";
import { useState, useEffect, useRef } from "react";
import { Download, Monitor } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { isBrowserDesktopCandidate } from "~/lib/desktop-candidate";
import { turnOffDesktopBanner } from "~/lib/desktop-banner-pref";
import { currentPagePath, openInDesktopApp } from "~/lib/open-in-desktop";

// Where a dismissal was kept before the cookie.
const OLD_DISMISS_KEY = "dali:desktop-banner:dismissed";

type State = "hidden" | "visible" | "trying" | "fallback";

function dismissedBefore(): boolean {
  try {
    return window.localStorage.getItem(OLD_DISMISS_KEY) !== null;
  } catch {
    return false;
  }
}

export function DesktopBanner({ shown }: { shown: boolean }) {
  const [state, setState] = useState<State>(shown ? "visible" : "hidden");
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (shown && (!isBrowserDesktopCandidate() || dismissedBefore())) {
      turnOffDesktopBanner();
      setState("hidden");
    }
    return () => {
      cancelRef.current?.();
    };
  }, []);

  function openInApp() {
    setState("trying");
    cancelRef.current?.();
    cancelRef.current = openInDesktopApp(currentPagePath(), {
      onFallback: () => setState("fallback"),
    });
  }

  function dismiss() {
    cancelRef.current?.();
    turnOffDesktopBanner();
    setState("hidden");
  }

  if (state === "hidden") return null;

  return (
    <Notice
      icon={Monitor}
      className="m-2 flex-none"
      onClose={dismiss}
      action={
        <>
          {state === "visible" && (
            <Button size="sm" variant="secondary" onClick={openInApp}>
              Open in app
            </Button>
          )}
          {state !== "trying" && (
            <a href="/download" className={buttonClasses("secondary", "sm")}>
              <Download className="size-icon-sm" aria-hidden />
              Download
            </a>
          )}
        </>
      }
    >
      {state === "trying"
        ? "Opening…"
        : state === "fallback"
          ? "App not installed?"
          : "Get the DALI OS desktop app for tabs and native notifications."}
    </Notice>
  );
}
