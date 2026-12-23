import { prisma } from "~/lib/db.server";
import { loadAncestorChains } from "~/drive/lib/page-ancestry.server";
import { LAB_TERMS, termsFromDocs } from "~/calendar/lib/meeting-terms";

const MAX_DOCS = 60;
const MAX_FEATURES = 40;
const MAX_LABEL_CHARS = 80;
const MAX_DESCRIPTION_CHARS = 600;

export type KnownTerms = {
  project: { name: string; description: string } | null;
  partners: string[];
  features: string[];
  labTerms: string[];
  docTerms: string[];
};

const oneLine = (text: string, max = MAX_LABEL_CHARS) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** The note's project, from its documentName ("doc:<pageId>:body"), or null
 *  when the note isn't a Drive page on a project. */
export async function projectForRecording(documentName: string): Promise<string | null> {
  const [entity, pageId] = documentName.split(":");
  if (entity !== "doc" || !pageId) return null;
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { workspaceType: true, workspaceId: true },
  });
  return page?.workspaceType === "Project" ? page.workspaceId : null;
}

/** Text of the project's documents, minus recorded notes (they repeat the
 *  mishearings) and anything inside a folder with its own access. */
async function sharedDocTexts(projectId: string): Promise<string[]> {
  const pages = await prisma.page.findMany({
    where: { workspaceType: "Project", workspaceId: projectId, archivedAt: null, searchIndex: { content: { not: "" } } },
    orderBy: { updatedAt: "desc" },
    take: MAX_DOCS,
    select: { id: true, searchIndex: { select: { content: true } } },
  });
  if (pages.length === 0) return [];

  const [recordings, chains] = await Promise.all([
    prisma.meetingRecording.findMany({
      where: { documentName: { in: pages.map((p) => `doc:${p.id}:body`) } },
      select: { documentName: true },
    }),
    loadAncestorChains(pages.map((p) => p.id)),
  ]);
  const recorded = new Set(recordings.map((r) => r.documentName));
  return pages
    .filter((p) => !recorded.has(`doc:${p.id}:body`))
    .filter((p) => (chains.get(p.id) ?? []).every((row) => row.scopeKind === null))
    .map((p) => p.searchIndex!.content);
}

/** Names and terms the transcript is likely to contain, to correct mishearings against. */
export async function resolveKnownTerms(projectId: string | null, rosterNames: string[]): Promise<KnownTerms> {
  const none: KnownTerms = { project: null, partners: [], features: [], labTerms: [...LAB_TERMS], docTerms: [] };
  if (!projectId) return none;

  const [project, partnerLinks, epics, docTexts] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, description: true, domainScopes: { select: { scope: true } } },
    }),
    prisma.projectPartner.findMany({
      where: { projectId },
      select: {
        partnerOrg: {
          select: {
            name: true,
            memberships: { where: { endedAt: null }, select: { contact: { select: { name: true } } } },
          },
        },
      },
    }),
    prisma.epic.findMany({
      where: { projectId, archivedAt: null },
      orderBy: { position: "asc" },
      select: { title: true, stories: { where: { archivedAt: null }, select: { title: true } } },
    }),
    sharedDocTexts(projectId),
  ]);
  if (!project) return none;

  const partners = [
    ...new Set(
      partnerLinks.flatMap(({ partnerOrg }) => [
        ...partnerOrg.memberships.map((m) => oneLine(m.contact.name)),
        oneLine(partnerOrg.name),
      ]),
    ),
  ].filter(Boolean);
  const features = [
    ...new Set([...epics.map((e) => e.title), ...epics.flatMap((e) => e.stories.map((s) => s.title))].map((t) => oneLine(t))),
  ]
    .filter(Boolean)
    .slice(0, MAX_FEATURES);
  const projectText = [project.name, project.description ?? "", ...project.domainScopes.map((s) => s.scope)].join("\n");
  const listed = [...rosterNames, ...partners, ...LAB_TERMS, project.name].flatMap((name) => name.split(/[\s-]+/));

  return {
    project: { name: oneLine(project.name), description: oneLine(project.description ?? "", MAX_DESCRIPTION_CHARS) },
    partners,
    features,
    labTerms: [...LAB_TERMS],
    docTerms: termsFromDocs([projectText, ...docTexts], listed),
  };
}

export function knownTermsForPrompt(terms: KnownTerms): string {
  const { project } = terms;
  return [
    project && `Project: ${project.name}${project.description ? `. ${project.description}` : ""}`,
    terms.partners.length > 0 && `Partner contacts (not DALI members): ${terms.partners.join(", ")}`,
    `Lab terms: ${terms.labTerms.join(", ")}`,
    terms.features.length > 0 && `Project features: ${terms.features.join("; ")}`,
    terms.docTerms.length > 0 && `Words from the project's documents: ${terms.docTerms.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}
