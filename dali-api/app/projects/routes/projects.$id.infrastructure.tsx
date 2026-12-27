import { useLoaderData, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/projects.$id.infrastructure";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { loadInfraPage } from "~/lib/infra/infra-page.server";
import { loadPageSetup } from "~/lib/infra/setup/page.server";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { InfraPage } from "~/components/infra/InfraPage";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `Infrastructure · ${data?.page.project.name ?? "Project"} · DALI OS` },
];

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const project = (data as { page?: { project: { id: string; name: string } } }).page?.project;
    if (!project) return null;
    return [
      { label: "Projects", to: "/projects" },
      { label: project.name, to: `/projects/${project.id}` },
      { label: "Infrastructure" },
    ];
  },
};

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, []);
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;

  const page = await loadInfraPage(params.id, auth.user.sub, request);
  if (!page) throw new Response("Not found", { status: 404 });
  const setup = await loadPageSetup(params.id, auth.user.sub, request);
  return { page, setup };
}

export default function ProjectInfrastructure() {
  const { page, setup } = useLoaderData<typeof loader>();
  return <InfraPage data={page} setup={setup} />;
}
