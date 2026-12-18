import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { ensureProjectGroup } from "~/lib/groups.server";
import { BadRequestError, ForbiddenError } from "~/lib/http-error";
import {
  isAllowedRepo,
  isAllowedTeamSlug,
  normalizeGithubTeamSlug,
  parseGithubRepoUrl,
  repoUrlRule,
} from "~/lib/github-repo-policy.server";
import { isProjectImageValueAllowed } from "./project-image-keys";
import { PROJECT_STATUSES, type ProjectStatus } from "./project-lifecycle";

export type ProjectSettingsPatch = {
  name?: string;
  status?: string;
  iconEmoji?: string;
  description?: string;
  imageUrl?: string;
  isPrivate?: boolean;
  recordingPolicy?: "Allowed" | "Disabled";
  calendarEmail?: string;
  repoUrls?: string[];
  figmaUrls?: string[];
  paperUrls?: string[];
  magicPatternsUrls?: string[];
  deploymentUrl?: string;
  deploymentUrlPartnerVisible?: boolean;
  termCount?: number;
  githubTeamSlug?: string;
  slackChannelName?: string;
  slackChannelId?: string;
  teamGroupEmail?: string;
  meetingNoteTemplateId?: string;
  publicWriteupPageId?: string;
};

const CORE_ONLY_FIELDS = [
  "status",
  "isPrivate",
  "recordingPolicy",
  "calendarEmail",
  "repoUrls",
  "githubTeamSlug",
  "slackChannelName",
  "slackChannelId",
  "teamGroupEmail",
] as const;

const SLACK_CHANNEL_NAME = /^[a-z0-9_-]{1,80}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkedRepoUrls(urls: string[], existing: string[]): string[] {
  const out: string[] = [];
  for (const raw of cleanList(urls)) {
    if (existing.includes(raw)) {
      out.push(raw);
      continue;
    }
    const repo = parseGithubRepoUrl(raw);
    if (!repo || !isAllowedRepo(repo)) throw new BadRequestError(`${raw} can't be added. ${repoUrlRule()}`);
    out.push(`https://github.com/${repo}`);
  }
  return [...new Set(out)];
}

export { normalizeGithubTeamSlug };

export function normalizeSlackChannelName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  return trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-_\s]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

export function linesToList(raw: string): string[] {
  return raw
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeTermCount(n: number): number {
  return Math.max(1, Math.floor(n) || 1);
}

const blankToNull = (s: string) => s.trim() || null;
const cleanList = (urls: string[]) => urls.map((u) => u.trim()).filter(Boolean);

export async function updateProjectSettings(
  opts: {
    projectId: string;
    actorId: string;
    isCore: boolean;
    patch: ProjectSettingsPatch;
    request?: Request;
    onlyIfMeetingNoteTemplateId?: string;
  },
  tx?: EventTx,
): Promise<void> {
  const { projectId, patch } = opts;
  const provided = Object.entries(patch)
    .filter(([, v]) => v !== undefined)
    .map(([k]) => k);

  const coreOnly = CORE_ONLY_FIELDS.filter((f) => provided.includes(f));
  if (coreOnly.length > 0 && !opts.isCore) {
    throw new ForbiddenError(`Only Core can change project ${coreOnly.join(", ")}.`);
  }
  if (patch.status !== undefined && !PROJECT_STATUSES.includes(patch.status as ProjectStatus)) {
    throw new BadRequestError(`Invalid status. Must be one of: ${PROJECT_STATUSES.join(", ")}.`);
  }

  const data: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new BadRequestError("Project name is required.");
    data.name = name;
  }
  if (patch.status !== undefined) data.status = patch.status as ProjectStatus;
  if (patch.iconEmoji !== undefined) data.iconEmoji = blankToNull(patch.iconEmoji);
  if (patch.description !== undefined) data.description = blankToNull(patch.description);
  if (patch.imageUrl !== undefined) data.imageUrl = blankToNull(patch.imageUrl);
  if (patch.isPrivate !== undefined) data.isPrivate = patch.isPrivate;
  if (patch.recordingPolicy !== undefined) data.recordingPolicy = patch.recordingPolicy;
  if (patch.calendarEmail !== undefined) {
    data.calendarEmail = blankToNull(patch.calendarEmail);
    if (data.calendarEmail && !EMAIL.test(data.calendarEmail as string)) {
      throw new BadRequestError("The calendar address must be an email address.");
    }
  }
  if (patch.repoUrls !== undefined) {
    const current = await prisma.project.findUnique({ where: { id: projectId }, select: { repoUrls: true } });
    data.repoUrls = checkedRepoUrls(patch.repoUrls, current?.repoUrls ?? []);
  }
  if (patch.figmaUrls !== undefined) data.figmaUrls = cleanList(patch.figmaUrls);
  if (patch.paperUrls !== undefined) data.paperUrls = cleanList(patch.paperUrls);
  if (patch.magicPatternsUrls !== undefined) data.magicPatternsUrls = cleanList(patch.magicPatternsUrls);
  if (patch.deploymentUrl !== undefined) data.deploymentUrl = blankToNull(patch.deploymentUrl);
  if (patch.deploymentUrlPartnerVisible !== undefined) {
    data.deploymentUrlPartnerVisible = patch.deploymentUrlPartnerVisible;
  }
  if (patch.termCount !== undefined) data.termCount = normalizeTermCount(patch.termCount);
  if (patch.githubTeamSlug !== undefined) {
    const slug = normalizeGithubTeamSlug(patch.githubTeamSlug);
    if (patch.githubTeamSlug.trim() && !isAllowedTeamSlug(slug ?? "")) {
      throw new BadRequestError(
        "That GitHub team can't be used. Team slugs use lowercase letters, numbers and hyphens, and protected teams are off limits.",
      );
    }
    data.githubTeamSlug = slug;
  }
  if (patch.slackChannelId !== undefined) data.slackChannelId = blankToNull(patch.slackChannelId);
  if (patch.teamGroupEmail !== undefined) data.teamGroupEmail = blankToNull(patch.teamGroupEmail);
  if (patch.meetingNoteTemplateId !== undefined) data.meetingNoteTemplateId = blankToNull(patch.meetingNoteTemplateId);
  if (patch.publicWriteupPageId !== undefined) data.publicWriteupPageId = blankToNull(patch.publicWriteupPageId);
  if (patch.slackChannelName !== undefined) {
    const name = normalizeSlackChannelName(patch.slackChannelName);
    if (patch.slackChannelName.trim() && !SLACK_CHANNEL_NAME.test(name ?? "")) {
      throw new BadRequestError("Slack channel names use lowercase letters, numbers, hyphens and underscores, up to 80 characters.");
    }
    data.slackChannelName = name;
  }

  if (Object.keys(data).length === 0) {
    throw new BadRequestError("No fields to update were provided.");
  }

  const keys = Object.keys(data);
  const existing = await prisma.project.findUnique({
    where: { id: projectId },
    select: Object.fromEntries(keys.map((k) => [k, true])),
  });
  const before = (existing ?? {}) as Record<string, unknown>;
  if (
    typeof data.imageUrl === "string" &&
    !isProjectImageValueAllowed(data.imageUrl, projectId, [before.imageUrl as string | null | undefined])
  ) {
    throw new BadRequestError("That image wasn't uploaded for this project. Upload it again.");
  }
  const changed = existing ? keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(data[k])) : keys;
  const actor = memberActor(opts.actorId);

  await withEventsTx(tx, async (db) => {
    if (opts.onlyIfMeetingNoteTemplateId !== undefined) {
      const { count } = await db.project.updateMany({
        where: { id: projectId, meetingNoteTemplateId: opts.onlyIfMeetingNoteTemplateId },
        data,
      });
      if (count === 0) return;
    } else {
      await db.project.update({ where: { id: projectId }, data });
    }
    const fields = changed.filter((k) => k !== "status");
    if (fields.length > 0) {
      await emit(db, { type: "project.updated", entityId: projectId, actor, data: { fields }, request: opts.request });
    }
    if (changed.includes("status")) {
      await emit(db, {
        type: "project.status.changed",
        entityId: projectId,
        actor,
        data: { from: String(before.status ?? ""), to: String(data.status) },
        request: opts.request,
      });
    }
  });
  if (typeof data.name === "string") await ensureProjectGroup(projectId, data.name);
}
