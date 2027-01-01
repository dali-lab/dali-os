import { prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import { BadRequestError } from "~/lib/http-error";
import { LINKS_MAX, LINK_NAME_MAX, normalizeLinkUrl, ownUrls } from "./project-links";
import { hostLabel } from "./overview";
import { emitProjectUpdated, type ProjectEdit } from "./project-settings.server";

function checkedName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length > LINK_NAME_MAX) throw new BadRequestError(`Keep the name to ${LINK_NAME_MAX} characters.`);
  return name;
}

/** Names one of the project's own links. A blank name goes back to the usual one. */
export async function renameOwnLink(args: ProjectEdit & { url: string; label: string }): Promise<void> {
  const { projectId, url } = args;
  const label = checkedName(args.label);
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { deploymentUrl: true, repoUrls: true, figmaUrls: true },
  });
  if (!project || !ownUrls(project).includes(url)) throw new BadRequestError("That link is no longer on this project.");
  await withEvents(async (tx) => {
    if (label) {
      await tx.projectLink.upsert({
        where: { projectId_url: { projectId, url } },
        create: { projectId, url, label, renames: true },
        update: { label, renames: true },
      });
    } else {
      await tx.projectLink.deleteMany({ where: { projectId, url } });
    }
    await emitProjectUpdated(tx, args, ["links"]);
  });
}

/** Adds a link, or changes the one named by `id`. */
export async function saveProjectLink(args: ProjectEdit & { id: string | null; url: string; label: string }): Promise<void> {
  const { projectId, id } = args;
  const url = normalizeLinkUrl(args.url);
  if (!url) throw new BadRequestError("Enter a web link, like https://example.com.");
  const label = checkedName(args.label) || hostLabel(url).slice(0, LINK_NAME_MAX);
  const [project, links] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { deploymentUrl: true, repoUrls: true, figmaUrls: true },
    }),
    prisma.projectLink.findMany({ where: { projectId }, select: { id: true, url: true, renames: true } }),
  ]);
  if (!project) throw new BadRequestError("That project no longer exists.");
  if (id && !links.some((l) => l.id === id && !l.renames)) throw new BadRequestError("That link was already removed.");
  const same = links.find((l) => l.url === url && l.id !== id);
  const own = ownUrls(project).some((u) => normalizeLinkUrl(u) === url);
  if (own || (same && !same.renames)) throw new BadRequestError("That link is already here.");
  if (!id && links.filter((l) => !l.renames).length >= LINKS_MAX) {
    throw new BadRequestError(`A project can have ${LINKS_MAX} added links. Remove one first.`);
  }
  await withEvents(async (tx) => {
    if (same) await tx.projectLink.delete({ where: { id: same.id } });
    if (id) await tx.projectLink.update({ where: { id }, data: { url, label } });
    else await tx.projectLink.create({ data: { projectId, url, label } });
    await emitProjectUpdated(tx, args, ["links"]);
  });
}

export async function removeProjectLink(args: ProjectEdit & { id: string }): Promise<void> {
  await withEvents(async (tx) => {
    const { count } = await tx.projectLink.deleteMany({ where: { id: args.id, projectId: args.projectId, renames: false } });
    if (count > 0) await emitProjectUpdated(tx, args, ["links"]);
  });
}
