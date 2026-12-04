import type { Route } from "./+types/docs-proxy";
import { proxyDocsRequest } from "~/lib/docs-proxy.server";
import { DEVELOPER_ACCESS } from "~/lib/developer-access";
import { requireLabViewer } from "~/lib/lab-viewer.server";

export async function loader({ request }: Route.LoaderArgs) {
  await requireLabViewer(request, DEVELOPER_ACCESS);
  return proxyDocsRequest(request);
}

export async function action({ request }: Route.ActionArgs) {
  await requireLabViewer(request, DEVELOPER_ACCESS);
  return proxyDocsRequest(request);
}
