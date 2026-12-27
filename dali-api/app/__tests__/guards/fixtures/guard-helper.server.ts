import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";

export async function requireFixtureCore(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) throw auth.response;
  if (!(await isCore(auth.user.sub, request))) throw new Response(null, { status: 403 });
  return auth;
}

export async function loadFixturePage(request: Request) {
  const auth = await requireFixtureCore(request);
  return { userId: auth.user.sub };
}

export async function tailorFixturePage(userId: string, request: Request) {
  return { showCoreTools: await isCore(userId, request) };
}
