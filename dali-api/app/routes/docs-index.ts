import { redirect } from "react-router";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { DEVELOPER_DOCS_ACCESS } from "~/lib/developer-access";
import { docHref, DOCS_HOME_SLUG } from "~/docs/model";
import type { Route } from "./+types/docs-index";

export async function loader({ request }: Route.LoaderArgs) {
  await requireLabViewer(request, DEVELOPER_DOCS_ACCESS);
  return redirect(docHref(DOCS_HOME_SLUG));
}
