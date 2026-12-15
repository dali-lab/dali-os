import { prisma } from "~/lib/db.server";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";

/** Names each page's creator and each file's uploader with three batched reads for the whole listing. */
export async function withOwnerNames(scopes: DriveTreeScope[]): Promise<DriveTreeScope[]> {
  const pageIds = new Set<string>();
  const fileIds = new Set<string>();
  for (const scope of scopes) {
    for (const item of scope.items) {
      if (item.type === "file") fileIds.add(item.id);
      else if (item.type === "doc" || item.type === "folder" || item.type === "form") pageIds.add(item.id);
    }
  }
  const [pages, files] = await Promise.all([
    pageIds.size ? prisma.page.findMany({ where: { id: { in: [...pageIds] } }, select: { id: true, createdById: true } }) : [],
    fileIds.size
      ? prisma.projectFile.findMany({ where: { id: { in: [...fileIds] } }, select: { id: true, currentVersion: { select: { uploadedById: true } } } })
      : [],
  ]);
  const ownerOf = new Map<string, string>();
  for (const p of pages) if (p.createdById) ownerOf.set(p.id, p.createdById);
  for (const f of files) if (f.currentVersion?.uploadedById) ownerOf.set(f.id, f.currentVersion.uploadedById);
  const userIds = [...new Set(ownerOf.values())];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
  return scopes.map((scope) => ({
    ...scope,
    items: scope.items.map((item) => {
      const owner = ownerOf.get(item.id);
      return owner ? { ...item, ownerName: names.get(owner) ?? null } : item;
    }),
  }));
}
