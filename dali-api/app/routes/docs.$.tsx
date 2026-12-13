import { data } from "react-router";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { DEVELOPER_DOCS_ACCESS } from "~/lib/developer-access";
import { DOC_NAV, docPages, findDocPage } from "~/docs/library";
import { extractOutline, locateDoc } from "~/docs/model";
import { loadHelpNav } from "~/help/nav.server";
import { HELP_ROOT } from "~/help/nav";
import { HelpLayout } from "~/components/help/HelpLayout";
import { DocsArticle } from "~/components/docs/DocsArticle";
import type { Route } from "./+types/docs.$";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: data && "title" in data ? `${data.title} · Help · DALI OS` : "Help · DALI OS" },
];

export const handle = {
  breadcrumbTrail: (d: unknown) => {
    const page = d as { title?: string; section?: string | null } | undefined;
    if (!page?.title) return null;
    return [
      { label: "Help", to: HELP_ROOT },
      ...(page.section ? [{ label: page.section }] : []),
      { label: page.title },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { userId, roles } = await requireLabViewer(request, DEVELOPER_DOCS_ACCESS);
  const slug = (params["*"] ?? "").replace(/^\/+|\/+$/g, "");
  const page = findDocPage(slug);
  if (!page) throw data("Not found", { status: 404 });
  const pages = docPages();
  const { nav } = await loadHelpNav({ userId, roles, request }, { doc: slug });
  return {
    title: page.title,
    description: page.description,
    body: page.body,
    section: locateDoc(DOC_NAV, slug)?.section ?? null,
    nav,
    outline: extractOutline(page.body),
    slugs: [...pages.keys()],
  };
}

export default function DocsPage({ loaderData }: Route.ComponentProps) {
  const { nav, outline, slugs, title, description, body } = loaderData;
  return (
    <HelpLayout nav={nav} outline={outline}>
      <DocsArticle title={title} description={description} body={body} slugs={new Set(slugs)} />
    </HelpLayout>
  );
}
