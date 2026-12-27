import type { Route } from "./+types/api.drive.preview";
import { requireLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { canViewFile } from "~/lib/fileAccess.server";
import { canPreviewInline, categorize, inlineContentType, resolveContentType } from "~/lib/file-type";
import { getDownloadUrl, isS3Configured } from "~/lib/s3.server";

const LINK_SECONDS = 5 * 60;

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const fileId = new URL(request.url).searchParams.get("fileId");
  const notFound = () => Response.json({ error: "File not found" }, { status: 404 });
  if (!fileId) return notFound();

  const file = await prisma.projectFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      archivedAt: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      currentVersion: { select: { s3Key: true, fileName: true, contentType: true } },
    },
  });
  if (!file || file.archivedAt !== null || !file.currentVersion) return notFound();
  if (!(await canViewFile(gate.auth.user.sub, file, request))) return notFound();

  const { s3Key, fileName } = file.currentVersion;
  const contentType = resolveContentType(fileName, file.currentVersion.contentType);
  const kind = categorize({ fileName, contentType });
  if (!canPreviewInline(kind)) {
    return Response.json({ error: "There's no preview for this file" }, { status: 415 });
  }
  const url = isS3Configured()
    ? await getDownloadUrl(s3Key, { inline: true, contentType: inlineContentType(fileName, contentType), expiresIn: LINK_SECONDS })
    : `/api/upload/raw?key=${encodeURIComponent(s3Key)}`;
  return Response.json({ url, kind, contentType });
}
