import { Link, redirect } from "react-router";
import { requireAuth, isNonMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { loadHelpPage } from "~/help/nav.server";
import { HelpLayout } from "~/components/help/HelpLayout";
import type { Route } from "./+types/help.articles._index";

export const meta: Route.MetaFunction = () => [{ title: "All guides · Help · DALI OS" }];

export const handle = {
  breadcrumbTrail: () => [{ label: "Help", to: "/help" }, { label: "All guides" }],
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (await isNonMember(auth, request)) return redirect("/portal");
  const roles = await getUserRoles(auth.user.sub, request);
  const { visible, nav } = await loadHelpPage({ userId: auth.user.sub, roles, request }, null);
  return { nav, articles: visible.map(({ slug, title, summary, url }) => ({ slug, title, summary, url })) };
}

export default function HelpArticlesIndex({ loaderData }: Route.ComponentProps) {
  return (
    <HelpLayout nav={loaderData.nav}>
      <main className="min-w-0 max-w-[760px] flex-1">
        <h1 className="font-heading text-4xl font-medium tracking-tight text-os-fg">All guides</h1>
        <ul className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
          {loaderData.articles.map((a) => (
            <li key={a.slug}>
              <Link to={a.url} className="block px-4 py-3 transition hover:bg-muted/50">
                <span className="font-medium text-foreground">{a.title}</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{a.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </HelpLayout>
  );
}
