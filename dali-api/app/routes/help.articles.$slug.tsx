import { data, redirect } from "react-router";
import { requireAuth, isNonMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { loadHelpPage } from "~/help/nav.server";
import { HELP_NAV, HELP_ROOT, helpOpenAction, locateHelpArticle } from "~/help/nav";
import { extractOutline } from "~/docs/model";
import { DocsArticle } from "~/components/docs/DocsArticle";
import { HelpLayout } from "~/components/help/HelpLayout";
import type { Route } from "./+types/help.articles.$slug";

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
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (await isNonMember(auth, request)) return redirect("/portal");
  const roles = await getUserRoles(auth.user.sub, request);
  const { visible, nav } = await loadHelpPage({ userId: auth.user.sub, roles, request }, params.slug);
  const article = visible.find((a) => a.slug === params.slug);
  if (!article) throw data("Not found", { status: 404 });
  if (article.url !== new URL(request.url).pathname) return redirect(article.url);
  return {
    title: article.title,
    summary: article.summary,
    body: article.body,
    section: locateHelpArticle(HELP_NAV, article.slug),
    nav,
    outline: extractOutline(article.body),
    action: helpOpenAction(article.title, article.paths),
  };
}

export default function HelpArticlePage({ loaderData }: Route.ComponentProps) {
  const { nav, outline, title, summary, body, action } = loaderData;
  return (
    <HelpLayout nav={nav} outline={outline}>
      <DocsArticle title={title} description={summary} body={body} slugs={new Set()} numberedSteps action={action} />
    </HelpLayout>
  );
}
