import { useLoaderData } from "react-router";
import type { Route } from "./+types/projects.$id.infrastructure";
import { requireAuth, redirectNonMemberToPortal } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { loadInfraPage } from "~/lib/infra/infra-page.server";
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

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectNonMemberToPortal(auth, request);
  if (portalRedirect) return portalRedirect;

  const page = await loadInfraPage(params.id, auth.user.sub, request);
  if (!page) throw new Response("Not found", { status: 404 });
  return { page };
}

export default function ProjectInfrastructure() {
  const { page } = useLoaderData<typeof loader>();
  return <InfraPage data={page} />;
}
