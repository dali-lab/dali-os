import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { auth } from "~/lib/betterauth.server";

const ADMIN_PLUGIN_PATH = /^\/api\/auth\/+admin(\/|$)/i;

function handle(request: Request): Response | Promise<Response> {
  if (ADMIN_PLUGIN_PATH.test(new URL(request.url).pathname)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return auth.handler(request);
}

export async function loader({ request }: LoaderFunctionArgs) {
  return handle(request);
}

export async function action({ request }: ActionFunctionArgs) {
  return handle(request);
}
