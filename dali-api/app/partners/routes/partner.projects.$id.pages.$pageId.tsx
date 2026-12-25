import { useLoaderData } from "react-router";
import { FileText, FolderKanban } from "lucide-react";
import type { Route } from "./+types/partner.projects.$id.pages.$pageId";
import { prisma } from "~/lib/db.server";
import { getCollabToken } from "~/lib/collab-token.server";
import { getPresenceUser } from "~/lib/presence-user.server";
import { requirePartner } from "~/partners/lib/partner-auth.server";
import { partnerHasProjectAccess } from "~/partners/lib/partner-access";
import { PartnerDocumentView } from "~/partners/components/PartnerDocumentView";

export const meta: Route.MetaFunction = ({ data }) => {
  const t = (data as { page?: { title: string } } | undefined)?.page?.title;
  return [{ title: t ? `${t} · DALI OS` : "Document · DALI OS" }];
};

type TrailData = {
  projectId: string;
  projectName: string;
  projectEmoji: string | null;
  page: { title: string; iconEmoji: string | null };
};

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as TrailData;
    return [
      {
        label: d.projectName,
        to: `/partner/projects/${d.projectId}`,
        emoji: d.projectEmoji,
        icon: <FolderKanban className="size-icon-sm" />,
      },
      {
        label: d.page.title,
        emoji: d.page.iconEmoji,
        icon: <FileText className="size-icon-sm" />,
      },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { auth } = await requirePartner(request);
  if (!(await partnerHasProjectAccess(auth.user.sub, params.id!))) {
    throw new Response("Not found", { status: 404 });
  }

  // Only explicitly shared, live pages belonging to THIS project — a shared
  // page id from another project must 404 here. Mirrors authorizeCollabDoc,
  // which independently gates the websocket.
  const page = await prisma.page.findFirst({
    where: {
      id: params.pageId,
      workspaceType: "Project",
      workspaceId: params.id,
      archivedAt: null,
      partnerVisible: true,
    },
    select: { id: true, title: true, iconEmoji: true },
  });
  if (!page) throw new Response("Not found", { status: 404 });

  const project = await prisma.project.findUnique({
    where: { id: params.id },
    select: { name: true, iconEmoji: true },
  });
  if (!project) throw new Response("Not found", { status: 404 });

  const fallbackName =
    [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") ||
    auth.user.email;
  const presenceUser = await getPresenceUser(auth.user.sub, fallbackName);

  return {
    page,
    projectId: params.id!,
    projectName: project.name,
    projectEmoji: project.iconEmoji,
    collabToken: await getCollabToken(request),
    userName: presenceUser?.name ?? fallbackName,
    currentUserId: auth.user.sub,
  };
}

export default function PartnerProjectPage() {
  const { page, collabToken, userName, currentUserId } = useLoaderData<typeof loader>();

  return (
    <PartnerDocumentView
      pageId={page.id}
      title={page.title}
      collabToken={collabToken}
      userName={userName}
      currentUserId={currentUserId}
    />
  );
}
