import { redirect } from "react-router";
import type { Route } from "./+types/lab-site.$siteId";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { renderLabSitePage } from "~/journeys/lib/lab-site.server";

// The page runs learner code on the app's own domain. Without allow-same-origin
// it gets an opaque origin, so it can't read cookies or call the app as the viewer.
const SITE_HEADERS = {
  "Content-Security-Policy":
    "sandbox allow-scripts allow-modals allow-forms allow-popups allow-popups-to-escape-sandbox; frame-ancestors 'none'",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const path = params["*"] ?? "";
  const { pathname } = new URL(request.url);
  // Relative links between pages only resolve inside the site with the slash.
  if (!path && !pathname.endsWith("/")) throw redirect(`${pathname}/`);
  const html = await renderLabSitePage(auth.user.sub, params.siteId, path);
  if (html === null) {
    return new Response("Page not found.", {
      status: 404,
      headers: { ...SITE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(html, { headers: { ...SITE_HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}
