import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

export async function deleteProject(args: {
  projectId: string;
  name: string;
  excludedPageIds: string[];
  docNames: string[];
  actorId: string;
  request?: Request;
}): Promise<void> {
  await withEvents(async (tx) => {
    await tx.project.update({
      where: { id: args.projectId },
      data: { overviewPageId: null, prdPageId: null },
    });
    await tx.project.delete({ where: { id: args.projectId } });
    if (args.excludedPageIds.length) {
      await tx.page.deleteMany({ where: { id: { in: args.excludedPageIds } } });
    }
    if (args.docNames.length) {
      await tx.collabDocument.deleteMany({ where: { name: { in: args.docNames } } });
    }
    await emit(tx, {
      type: "project.deleted",
      entityId: args.projectId,
      actor: memberActor(args.actorId),
      data: {},
      auditMetadata: { name: args.name, systemPagesDeleted: args.excludedPageIds.length },
      request: args.request,
    });
  });
}
