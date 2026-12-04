import { data } from "react-router";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { DEVELOPER_ACCESS } from "~/lib/developer-access";
import { DOC_NAV, docPages, findDocPage } from "~/docs/library";
import { buildNavModel, extractOutline, locateDoc, DOCS_ROOT } from "~/docs/model";
import { DocsLayout } from "~/components/docs/DocsLayout";
import { DocsArticle } from "~/components/docs/DocsArticle";
import type { Route } from "./+types/docs.$";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: data && "title" in data ? `${data.title} · Developer docs · DALI OS` : "Developer docs · DALI OS" },
];

export const handle = {
  breadcrumbTrail: (d: unknown) => {
    const page = d as { title?: string; group?: string } | undefined;
    if (!page?.title) return null;
    return [
      { label: "Developer docs", to: DOCS_ROOT },
      ...(page.group ? [{ label: page.group }] : []),
      { label: page.title },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireLabViewer(request, DEVELOPER_ACCESS);
  const slug = (params["*"] ?? "").replace(/^\/+|\/+$/g, "");
  const page = findDocPage(slug);
  if (!page) throw data("Not found", { status: 404 });
  const pages = docPages();
  return {
    title: page.title,
    description: page.description,
    body: page.body,
    group: locateDoc(DOC_NAV, slug)?.group ?? null,
    nav: buildNavModel(DOC_NAV, pages, slug),
    outline: extractOutline(page.body),
    slugs: [...pages.keys()],
  };
}

export default function DocsPage({ loaderData }: Route.ComponentProps) {
  const { nav, outline, slugs, title, description, body } = loaderData;
  return (
    <DocsLayout nav={nav} outline={outline}>
      <DocsArticle title={title} description={description} body={body} slugs={new Set(slugs)} />
    </DocsLayout>
  );
}
