import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useMatches,
} from "react-router";
import { useEffect, useState } from "react";

import type { Route } from "./+types/root";
import "./app.css";
import {
  AnalyticsErrorReporter,
  reportBoundaryError,
} from "~/components/AnalyticsErrorReporter";
import { NavigationProgress } from "~/components/NavigationProgress";
import { ThemeSync } from "~/components/ThemeSync";
import { PasskeyEnrollmentPrompt } from "~/components/passkey/PasskeyEnrollmentPrompt";
import { ErrorScreen } from "~/components/ErrorScreen";
import { StaleBuildWatcher } from "~/components/StaleBuildWatcher";
import { buttonClasses } from "~/components/ui/Button";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { MeetingNoteOpenWatcher } from "~/calendar/components/MeetingNoteOpenWatcher";
import { PresenceStatusProvider } from "~/components/presence/PresenceStatusProvider";
import { THEME_BOOT_SRC } from "~/lib/theme";
import { isBuildStale, isChunkLoadError, reloadForNewBuild } from "~/lib/stale-build";

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  {
    rel: "preconnect",
    href: "https://fonts.gstatic.com",
    crossOrigin: "anonymous",
  },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Dosis:wght@600;700;800&family=Inter:wght@300;400;500;600;700;800&family=Open+Sans:wght@300;400;600;700&family=JetBrains+Mono:wght@400;500;600&family=Mulish:wght@400;500;600;700;900&family=Plus+Jakarta+Sans:wght@600;700&family=Press+Start+2P&display=swap",
  },
  { rel: "icon", href: "/icon-blue.svg", type: "image/svg+xml" },
  { rel: "alternate icon", href: "/favicon.ico" },
  { rel: "apple-touch-icon", href: "/icon-blue.svg" },
  { rel: "mask-icon", href: "/icon-blue.svg", color: "#1E5779" },
  { rel: "manifest", href: "/manifest.webmanifest" },
];

// og:site_name and application-name pin the app's name to "DALI OS" for
// crawlers (Google's OAuth verification reads these). Without them Google
// falls back to the domain/favicon and resolves the name as "DALI Lab",
// which fails the consent-screen name-match check.
export const meta: Route.MetaFunction = () => [
  { title: "DALI OS" },
  { name: "application-name", content: "DALI OS" },
  { property: "og:site_name", content: "DALI OS" },
  { property: "og:title", content: "DALI OS" },
];

export function Layout({ children }: { children: React.ReactNode }) {
  // The v2 design (the sidebar redesign's scale and dress) rides the
  // desktop-tabs flag. The gate is a data attribute on <html> — app.css keys
  // its html[data-v2] layer on it — rendered server-side from the layout
  // loader's flag map so there is no flash of the other scale. A data
  // attribute, not a class: the theme boot script owns html's classList, and
  // React re-rendering a className here would wipe what it set.
  const matches = useMatches();
  const v2 = matches.some(
    (m) =>
      (m.data as { flags?: Record<string, boolean> } | undefined)?.flags?.[
        "desktop-tabs"
      ] === true,
  );

  // Published as a <meta> tag rather than an inline <script> so that
  // `script-src 'self'` in the CSP can stay strict. Only computed server-side;
  // on the client the DOM already carries it.
  const collabUrl =
    typeof window === "undefined"
      ? process.env.COLLAB_URL ??
        `ws://localhost:${process.env.COLLAB_PORT ?? "3002"}`
      : document
          .querySelector('meta[name="collab-url"]')
          ?.getAttribute("content") ?? "";

  // Same meta-tag pattern: whether an AI provider key is configured (the
  // boolean only — never the key). Surfaces still opt in per-mount via the
  // DocEditor aiEnabled prop; this is the env half of the gate.
  const aiEnabled =
    typeof window === "undefined"
      ? Boolean(process.env.ANTHROPIC_API_KEY || process.env.DARTMOUTH_CHAT_API_KEY)
      : document.querySelector('meta[name="dali-ai-enabled"]')?.getAttribute("content") === "1";

  return (
    <html lang="en" suppressHydrationWarning data-v2={v2 ? "" : undefined}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta
          name="google-site-verification"
          content="s4kefSeLQR8Y2pXHEif-nQKDZXN5ZZ8GcD2r8X1ixC4"
        />
        <meta name="collab-url" content={collabUrl} suppressHydrationWarning />
        <meta name="dali-ai-enabled" content={aiEnabled ? "1" : "0"} suppressHydrationWarning />
        {/* Blocking boot so theme applies before first paint (CSP-safe static file). */}
        <script src={THEME_BOOT_SRC} />
        <Meta />
        <Links />
      </head>
      <body>
        <ThemeSync />
        <NavigationProgress />
        <ToastProvider>
          <DialogProvider>
            <MeetingNoteOpenWatcher />
            {/* Mounted at the document root so avatar presence dots work inside
                every workspace iframe too (each iframe is its own document).
                currentUserId is null here — root has no authed user; own-avatar
                status just resolves "active" via the normal status fetch. */}
            <PresenceStatusProvider currentUserId={null}>
              {children}
            </PresenceStatusProvider>
          </DialogProvider>
        </ToastProvider>
        {/* One-time in-app passkey enrollment offer; self-gates on eligibility
            + WebAuthn support + surface (see the component). */}
        <PasskeyEnrollmentPrompt />
        <AnalyticsErrorReporter />
        <StaleBuildWatcher />
        <ScrollRestoration />
        <Scripts />
        {/* Local-only DevStudio annotation overlay; stripped from prod builds. */}
        {import.meta.env.DEV && <script src="/devstudio.js" />}
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let heading = "Something went wrong";
  let description =
    "An unexpected error occurred. Try reloading the page, or head back home.";
  let stack: string | undefined;
  let notFound = false;

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      notFound = true;
      heading = "Page not found";
      description =
        "We couldn't find that page. It may have moved, or the link may be out of date.";
    } else {
      heading = `Error ${error.status}`;
      description =
        error.statusText ||
        "Something went wrong on our end. Try reloading, or head back home.";
    }
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    description = error.message;
    stack = error.stack;
  }

  // Only report genuine render-time errors — 404s and other intentional
  // routing responses are not crashes.
  const reportable = !isRouteErrorResponse(error) && error;

  // A tab left open across a deploy crashes here once its old bundle can't
  // load a chunk or render the new loaders' data (see lib/stale-build.ts).
  // Before showing the error card, check for that and quietly reload onto the
  // new build instead. Blank while checking so the card doesn't flash.
  const [recovering, setRecovering] = useState(Boolean(reportable));
  useEffect(() => {
    if (!reportable) return;
    if (typeof window === "undefined") return;
    let cancelled = false;
    (async () => {
      const stale = isChunkLoadError(error) || (await isBuildStale());
      if (cancelled) return;
      if (stale && reloadForNewBuild()) return;
      reportBoundaryError(error, window.location.pathname);
      setRecovering(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [reportable, error]);

  if (recovering) return null;

  // No layout route rendered, so nothing else supplies the os shell here.
  return (
    <div className="os-shell min-h-screen bg-os-bg text-foreground">
      <ErrorScreen heading={heading} description={description} stack={stack}>
        {/* Plain anchors, not <Link>: a full-document load is the robust way out
            even when a render crash has wedged the client router. */}
        <a href="/" className={buttonClasses("primary", "md")}>
          Go to home
        </a>
        {!notFound && (
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") window.location.reload();
            }}
            className={buttonClasses("secondary", "md")}
          >
            Reload page
          </button>
        )}
      </ErrorScreen>
    </div>
  );
}
