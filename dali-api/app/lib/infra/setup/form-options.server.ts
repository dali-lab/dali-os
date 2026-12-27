import { prisma } from "~/lib/db.server";
import { listProvisionTargets } from "~/lib/infra/provision.server";
import { rosterCount } from "./steps.server";
import type { SetupFormOptions } from "./types";

export function suggestName(projectName: string): string {
  return projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export async function getSetupFormOptions(projectId: string): Promise<SetupFormOptions | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      name: true,
      neonProjectIds: true,
      flyAppNames: true,
      flyWholeOrg: true,
      flyOrgSlug: true,
      repoUrls: true,
      githubTeamSlug: true,
    },
  });
  if (!project) return null;
  const targets = await listProvisionTargets();
  return {
    neonOrgs: targets.neonOrgs,
    flyOrgs: project.flyOrgSlug ? [project.flyOrgSlug] : targets.flyOrgs,
    existing: {
      database: project.neonProjectIds.length > 0,
      app: project.flyAppNames.length > 0 || (project.flyWholeOrg && !!project.flyOrgSlug),
      repo: project.repoUrls.length > 0,
    },
    suggestedName: suggestName(project.name),
    rosterCount: await rosterCount(projectId),
    githubTeamSlug: project.githubTeamSlug,
    githubOrg: process.env.GITHUB_ORG ?? null,
  };
}
