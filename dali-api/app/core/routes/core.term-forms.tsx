import { useLoaderData } from "react-router";
import type { Route } from "./+types/core.term-forms";
import { coreHandle } from "~/core/coreNav";
import { loadTermFormsOverviewPage } from "~/projects/lib/term-forms-page.server";
import { TermFormsOverview, type TermFormsOverviewProps } from "~/projects/components/term-forms/TermFormsOverview";

export const handle = coreHandle("term-forms");

export const meta: Route.MetaFunction = () => [{ title: "Term forms · Core · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  return loadTermFormsOverviewPage(request);
}

export default function TermFormsRoute() {
  const data = useLoaderData<typeof loader>();
  return <TermFormsOverview {...(data as unknown as TermFormsOverviewProps)} />;
}
