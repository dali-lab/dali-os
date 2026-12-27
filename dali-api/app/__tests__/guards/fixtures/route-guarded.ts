import { requireAuth } from "~/lib/auth";
import { getUserRoles, isAdmin, isCore } from "~/lib/roles";
import { loadFixturePage } from "./guard-helper.server";

async function requireLocalAdmin(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) throw auth.response;
  if (!(await isCore(auth.user.sub, request))) throw new Response(null, { status: 403 });
  return { auth, admin: await isAdmin(auth.user.sub) };
}

export async function loader({ request }: { request: Request }) {
  const { admin } = await requireLocalAdmin(request);
  return { admin };
}

export async function action({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isAdmin) return new Response(null, { status: 403 });
  return null;
}

export const delegated = (args: { request: Request }) => loadFixturePage(args.request);
