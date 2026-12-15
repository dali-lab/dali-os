import { Form } from "react-router";
import type { Route } from "./+types/logout";
import { clearSessionCookie, parseBearerHeader } from "~/lib/cookies";
import { logAuditEvent } from "~/lib/audit";
import { AuthButton } from "~/components/auth/AuthButton";
import { AuthShellV2 } from "~/components/auth/v2";

export const meta: Route.MetaFunction = () => [{ title: "DALI OS · Log out" }];

export async function loader({ request }: Route.LoaderArgs) {
  // Shipped mobile builds log out with a bearer GET. A web page cannot attach that header, so only this GET acts.
  if (parseBearerHeader(request) && !request.headers.get("Cookie")) return signOut(request);
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  return signOut(request);
}

export default function Logout() {
  return (
    <AuthShellV2 title="Log out of DALI OS?" hideLegal>
      <div className="flex flex-col gap-2">
        <Form method="post" reloadDocument>
          <AuthButton type="submit">Log out</AuthButton>
        </Form>
        <a
          href="/"
          className="flex h-10 w-full items-center justify-center rounded-lg text-sm font-semibold text-os-grey hover:text-foreground"
        >
          Stay signed in
        </a>
      </div>
    </AuthShellV2>
  );
}

async function signOut(request: Request): Promise<Response> {
  let userId: string | null = null;
  try {
    const { getBetterAuthUser } = await import("~/lib/betterauth-compat.server");
    userId = (await getBetterAuthUser(request))?.sub ?? null;
  } catch {
    // Attribution is best effort; a BetterAuth fault must not block logout.
  }
  await logAuditEvent({
    action: "logout",
    userId,
    request,
  });

  const headers = new Headers();
  clearSessionCookie(headers);

  try {
    const { auth } = await import("~/lib/betterauth.server");
    const { headers: baHeaders } = await auth.api.signOut({
      headers: request.headers,
      returnHeaders: true,
    });
    baHeaders.forEach((value, key) => {
      if (key.toLowerCase() === "set-cookie") headers.append("Set-Cookie", value);
    });
  } catch {
    // A failed BetterAuth sign-out must not block logout.
  }
  // Signing out mid-impersonation must not leave the admin's session for /login to restore.
  try {
    const { clearAdminSessionCookieHeader } = await import("~/lib/impersonation-restore.server");
    headers.append("Set-Cookie", await clearAdminSessionCookieHeader());
  } catch {
    // Same fault isolation as the sign-out above.
  }

  headers.set("Location", "/login");
  return new Response(null, { status: 302, headers });
}
