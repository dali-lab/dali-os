import { updateProjectSettings, type ProjectSettingsPatch } from "./project-settings.server";
import { prisma } from "~/lib/db.server";
import {
  ensureChannel,
  inviteUsersToChannel,
  slackErrorMessage,
  slackConfigured,
  SLACK_NOT_CONFIGURED_MESSAGE,
} from "~/slack/lib/slack-client";
import { resolveSlackIdsForInvite } from "~/slack/lib/slack-sync.server";
import { ensureTeam, addTeamMember, isNo2fa } from "~/lib/github";
import { isAllowedTeamSlug, normalizeGithubTeamSlug } from "~/lib/github-repo-policy.server";
import {
  workspaceConfigured,
  deriveProjectEmails,
  ensureWorkspaceGroup,
  addGroupMember,
} from "~/lib/google-workspace";
import {
  externalFinalizeAllowed,
  EXTERNAL_FINALIZE_SKIP_MESSAGE,
} from "~/projects/lib/finalize-external.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import {
  changeProjectAssignmentLevels,
  removeProjectAssignments,
  upsertProjectAssignment,
} from "./project-assignments.server";
import { notify } from "~/lib/notify.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { randomUUID } from "node:crypto";
import {
  staffingFinalizeWelcomeFollowUpKey,
  staffingFinalizeWelcomeKey,
} from "~/lib/outbound-keys.server";
import { findLatestStaffingWelcome } from "./staffing-welcome.server";
import { notifyAdminsOfPromotion, isLevelAdvance } from "~/lib/promotion-notify.server";
import type { Level } from "~/lib/level";
import { dedupeLiveAssignments, listNames } from "./staffing-board";
import { publishCycleChange } from "./staffing-events.server";
import { derivePairings, findDomainsMissingMentors } from "./mentorship-pairings";
import { grantTeamRepos } from "./github-team-sync";
import { possibleHireBlockers } from "./staffing-waitlist.server";
import { isCore } from "~/lib/roles";
import { setTermPi } from "~/partners/lib/partner-renewals.server";

const AUTOMATIONS = ["assignments", "slack", "gmail", "github"] as const;
type Automation = (typeof AUTOMATIONS)[number];

export const SLACK_WELCOME_MODES = ["edit", "new"] as const;
export type SlackWelcomeMode = (typeof SLACK_WELCOME_MODES)[number];

type StepResult = { status: "ok" | "skipped" | "error"; message: string };

function summarize(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" · ");
}

const SLACK_INVITE_USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  slackUserId: true,
  daliEmail: true,
  dartmouthEmail: true,
  personalEmail: true,
} as const;

export type FinalizeStaffingBody = {
  cycleId: string;
  projectId: string;
  automations: string[];
  slackChannel?: string;
  githubTeamSlug?: string;
  saveFieldsOnly?: boolean;
  promoteMentors?: boolean;
  piUserId?: string | null;
  slackWelcome?: SlackWelcomeMode;
};

export type FinalizeStaffingResult =
  | { saved: true }
  | { results: Record<Automation, StepResult> };

export class FinalizeNotFoundError extends Error {}
export class FinalizeInputError extends Error {}

export async function finalizeStaffing(
  actorId: string,
  body: FinalizeStaffingBody,
  request: Request,
): Promise<FinalizeStaffingResult> {
  const selected = new Set<Automation>(
    body.automations.filter((a): a is Automation =>
      (AUTOMATIONS as readonly string[]).includes(a),
    ),
  );

  if (!body.saveFieldsOnly && selected.size === 0) {
    throw new FinalizeInputError("No automations selected");
  }

  const cycle = await prisma.staffingCycle.findUnique({
    where: { id: body.cycleId },
    select: { id: true, termId: true, name: true },
  });
  if (!cycle) throw new FinalizeNotFoundError("Cycle not found");

  const project = await prisma.project.findUnique({
    where: { id: body.projectId },
    select: {
      id: true,
      name: true,
      githubTeamSlug: true,
      slackChannelId: true,
      slackChannelName: true,
      repoUrls: true,
      teamGroupEmail: true,
    },
  });
  if (!project) throw new FinalizeNotFoundError("Project not found");

  // ── saveFieldsOnly ──────────────────────────────────────────────────────────
  if (body.saveFieldsOnly) {
    const patch: ProjectSettingsPatch = {};
    if (body.slackChannel !== undefined) patch.slackChannelName = body.slackChannel;
    if (body.githubTeamSlug !== undefined) patch.githubTeamSlug = body.githubTeamSlug;
    if (Object.keys(patch).length > 0) {
      await updateProjectSettings({ projectId: project.id, actorId, isCore: true, patch, request });
    }
    if (body.piUserId !== undefined) {
      const piUserId = body.piUserId || null;
      if (piUserId && !(await isCore(piUserId, request))) {
        throw new FinalizeInputError("A PI must be a Core member.");
      }
      if (!(await setTermPi({ projectId: project.id, termId: cycle.termId, piUserId, actorId, request }))) {
        throw new FinalizeInputError("This project isn't running this term, so it can't have a PI.");
      }
    }
    return { saved: true };
  }

  const blockers = await possibleHireBlockers(cycle.id, project.id);
  if (blockers.length > 0) {
    throw new FinalizeInputError(
      `Accept or remove ${listNames(blockers)} first. Possible hires aren't members yet, so ${project.name} can't be finalized.`,
    );
  }

  const results: Record<Automation, StepResult> = {} as Record<Automation, StepResult>;

  // ── assignments ─────────────────────────────────────────────────────────────
  let confirmedCount = 0;
  let droppedCount = 0;
  if (selected.has("assignments")) {
    try {
      const cycleRows = await prisma.staffingAssignment.findMany({
        where: { staffingCycleId: cycle.id, status: { in: ["Proposed", "Confirmed"] } },
        select: {
          id: true,
          userId: true,
          projectId: true,
          domainId: true,
          level: true,
          status: true,
        },
      });
      const liveTarget = dedupeLiveAssignments(cycleRows).filter(
        (r) => r.projectId === project.id,
      );
      const targetKeys = new Set(liveTarget.map((r) => `${r.userId}|${r.domainId}`));

      const domains = await prisma.domain.findMany({ select: { id: true, name: true, isSystem: true } });
      const validDomainIds = new Set(domains.filter((d) => !d.isSystem).map((d) => d.id));
      const domainNameById = new Map(domains.map((d) => [d.id, d.name]));
      const target = liveTarget.filter((r) => validDomainIds.has(r.domainId));
      const skippedNames = (
        await prisma.user.findMany({
          where: {
            id: {
              in: liveTarget
                .filter((r) => !validDomainIds.has(r.domainId))
                .map((r) => r.userId),
            },
          },
          select: { firstName: true, lastName: true },
        })
      ).map((u) => `${u.firstName} ${u.lastName}`.trim());

      const droppedRows = cycleRows.filter(
        (r) =>
          r.status === "Confirmed" &&
          r.projectId === project.id &&
          !targetKeys.has(`${r.userId}|${r.domainId}`),
      );

      let pairsCreated = 0;
      let mentorsPromoted = 0;
      let mentorshipGaps: { domainId: string; menteeUserIds: string[] }[] = [];
      const promoteMentors = body.promoteMentors === true;
      const eligBumps = new Map<
        string,
        { userId: string; domainId: string; from: Level | null; to: Level }
      >();

      const assignmentCtx = { actorId, request };
      await withEvents(async (tx) => {
        const recordElig = async (userId: string, domainId: string, to: Level) => {
          const key = `${userId}:${domainId}`;
          const existing = eligBumps.get(key);
          if (existing) {
            existing.to = to;
            return;
          }
          const cur = await tx.domainEligibility.findUnique({
            where: { userId_domainId: { userId, domainId } },
            select: { level: true },
          });
          eligBumps.set(key, { userId, domainId, from: cur?.level ?? null, to });
        };

        for (const a of target) {
          if (a.status !== "Confirmed") {
            await tx.staffingAssignment.update({
              where: { id: a.id },
              data: { status: "Confirmed" },
            });
          }
          await upsertProjectAssignment(tx, {
            ...assignmentCtx,
            userId: a.userId,
            projectId: project.id,
            termId: cycle.termId,
            domainId: a.domainId,
            level: a.level,
          });
          await recordElig(a.userId, a.domainId, a.level);
          await tx.domainEligibility.upsert({
            where: { userId_domainId: { userId: a.userId, domainId: a.domainId } },
            update: { level: a.level, promotedBy: actorId },
            create: {
              userId: a.userId,
              domainId: a.domainId,
              level: a.level,
              promotedBy: actorId,
            },
          });
          confirmedCount++;
        }

        for (const d of droppedRows) {
          await tx.staffingAssignment.update({
            where: { id: d.id },
            data: { status: "Declined" },
          });
          await removeProjectAssignments(
            { userId: d.userId, projectId: project.id, termId: cycle.termId, domainId: d.domainId },
            assignmentCtx,
            tx,
          );
          droppedCount++;
        }

        const overrideRows = await tx.staffingMentorRole.findMany({
          where: { staffingCycleId: cycle.id },
          select: { userId: true, isMentor: true },
        });
        const roleOverride = new Map(overrideRows.map((r) => [r.userId, r.isMentor]));

        if (promoteMentors) {
          const overrideMentorIds = overrideRows.filter((r) => r.isMentor).map((r) => r.userId);
          if (overrideMentorIds.length > 0) {
            const belowP3 = await tx.projectAssignment.findMany({
              where: {
                projectId: project.id,
                termId: cycle.termId,
                userId: { in: overrideMentorIds },
                level: { not: "P3" },
              },
              select: { userId: true, domainId: true },
            });
            const promoted = new Set<string>();
            for (const r of belowP3) {
              await recordElig(r.userId, r.domainId, "P3");
              await tx.domainEligibility.upsert({
                where: { userId_domainId: { userId: r.userId, domainId: r.domainId } },
                update: { level: "P3", promotedBy: actorId },
                create: {
                  userId: r.userId,
                  domainId: r.domainId,
                  level: "P3",
                  promotedBy: actorId,
                },
              });
              await changeProjectAssignmentLevels(
                { userId: r.userId, termId: cycle.termId, domainId: r.domainId },
                "P3",
                assignmentCtx,
                tx,
              );
              await tx.staffingAssignment.updateMany({
                where: {
                  userId: r.userId,
                  staffingCycleId: cycle.id,
                  domainId: r.domainId,
                  status: { not: "Declined" },
                },
                data: { level: "P3" },
              });
              promoted.add(r.userId);
            }
            mentorsPromoted += promoted.size;
          }
        }

        const externalMentors = await tx.externalMentor.findMany({
          where: { staffingCycleId: cycle.id, projectId: project.id },
          select: { userId: true, domainId: true },
        });

        pairsCreated = await derivePairings(tx, project.id, cycle.termId, {
          roleOverride,
          externalMentors,
        });

        const roster = await tx.projectAssignment.findMany({
          where: { projectId: project.id, termId: cycle.termId },
          select: { userId: true, domainId: true, level: true },
        });
        mentorshipGaps = findDomainsMissingMentors(roster, { roleOverride, externalMentors });
      }, { timeout: 15_000 });

      const newlyConfirmed = target.filter((a) => a.status !== "Confirmed");
      if (newlyConfirmed.length > 0) {
        void notify({
          eventType: "staffing.assigned",
          createdByUserId: actorId,
          message: {
            vars: { itemTitle: project.name },
            link: `/projects/${project.id}`,
          },
          recipients: newlyConfirmed.map((a) => ({
            userId: a.userId,
            vars: {
              itemDetail: `${domainNameById.get(a.domainId) ?? "Unknown domain"} — ${a.level}, ${cycle.name}.`,
            },
          })),
        }).catch((err) =>
          console.error(`staffing finalize ${project.id}: notify failed`, err),
        );
      }

      for (const b of eligBumps.values()) {
        if (!isLevelAdvance(b.from, b.to)) continue;
        void notifyAdminsOfPromotion({
          userId: b.userId,
          actorId,
          summary: `was promoted to ${b.to} in ${domainNameById.get(b.domainId) ?? "a domain"}`,
        }).catch((err) =>
          console.error(`staffing finalize ${project.id}: promotion notify failed`, err),
        );
      }

      let mentorshipGapNote = "";
      if (mentorshipGaps.length > 0) {
        const menteeIds = [...new Set(mentorshipGaps.flatMap((g) => g.menteeUserIds))];
        const menteeUsers = await prisma.user.findMany({
          where: { id: { in: menteeIds } },
          select: { id: true, firstName: true, lastName: true },
        });
        const nameById = new Map(
          menteeUsers.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]),
        );
        mentorshipGapNote =
          "unpaired: " +
          mentorshipGaps
            .map((g) => {
              const domain = domainNameById.get(g.domainId) ?? "Unknown domain";
              const names = g.menteeUserIds.map((id) => nameById.get(id) ?? id).join(", ");
              return `${domain} (${names})`;
            })
            .join("; ") +
          " — needs a P3/Mentor";
      }

      results.assignments = {
        status: skippedNames.length > 0 ? "error" : "ok",
        message: summarize(
          confirmedCount === 0 && droppedCount === 0
            ? "Nothing proposed"
            : `${confirmedCount} confirmed`,
          droppedCount > 0 && `${droppedCount} removed`,
          pairsCreated > 0 && `${pairsCreated} paired`,
          mentorsPromoted > 0 && `${mentorsPromoted} promoted to P3`,
          skippedNames.length > 0 &&
            `${skippedNames.length} need a domain: ${skippedNames.join(", ")}`,
          mentorshipGapNote,
        ),
      };
    } catch (err) {
      results.assignments = { status: "error", message: slackErrorMessage(err) };
    }
  }

  // ── slack ────────────────────────────────────────────────────────────────────
  if (selected.has("slack")) {
    if (!externalFinalizeAllowed()) {
      results.slack = { status: "skipped" as const, message: EXTERNAL_FINALIZE_SKIP_MESSAGE };
    } else if (!slackConfigured()) {
      results.slack = { status: "skipped", message: SLACK_NOT_CONFIGURED_MESSAGE };
    } else {
      try {
        const roster = await prisma.staffingAssignment.findMany({
          where: { staffingCycleId: cycle.id, projectId: project.id, status: "Confirmed" },
          select: {
            level: true,
            domainId: true,
            user: { select: SLACK_INVITE_USER_SELECT },
          },
        });
        const [overrideRows, externalRows, projectTerm] = await Promise.all([
          prisma.staffingMentorRole.findMany({
            where: { staffingCycleId: cycle.id },
            select: { userId: true, isMentor: true },
          }),
          prisma.externalMentor.findMany({
            where: { staffingCycleId: cycle.id, projectId: project.id },
            select: { domainId: true, user: { select: { firstName: true, lastName: true } } },
          }),
          prisma.projectTerm.findUnique({
            where: { projectId_termId: { projectId: project.id, termId: cycle.termId } },
            select: { pi: { select: { firstName: true, lastName: true } } },
          }),
        ]);
        const overrideByUser = new Map(overrideRows.map((r) => [r.userId, r.isMentor]));
        const domainIds = [
          ...new Set([...roster.map((r) => r.domainId), ...externalRows.map((e) => e.domainId)]),
        ];
        const domainNames = new Map(
          (
            await prisma.domain.findMany({
              where: { id: { in: domainIds } },
              select: { id: true, displayName: true },
            })
          ).map((d) => [d.id, d.displayName]),
        );

        const desiredName = body.slackChannel?.trim() || project.slackChannelName || project.name;
        let channelId = project.slackChannelId;
        let channelNote = `#${desiredName}`;
        const nameChanged = desiredName !== project.slackChannelName;
        if (!channelId || nameChanged) {
          const ch = await ensureChannel(desiredName);
          channelId = ch.id;
          channelNote = ch.created ? `#${ch.name} (new)` : `#${ch.name}`;
          await updateProjectSettings({
            projectId: project.id,
            actorId,
            isCore: true,
            patch: { slackChannelId: channelId, slackChannelName: desiredName },
            request,
          });
        }

        const [coreRows, adminRows] = await Promise.all([
          prisma.coreAssignment.findMany({
            where: { termId: cycle.termId },
            select: { user: { select: SLACK_INVITE_USER_SELECT } },
          }),
          prisma.adminMembership.findMany({
            select: { user: { select: SLACK_INVITE_USER_SELECT } },
          }),
        ]);
        const candidates = [
          ...roster.map((r) => r.user),
          ...coreRows.map((r) => r.user),
          ...adminRows.map((r) => r.user),
        ];
        const { slackIds, unresolvedUserIds } = await resolveSlackIdsForInvite(candidates);
        const missingMembers = unresolvedUserIds.length;
        const inv = await inviteUsersToChannel(channelId!, slackIds);

        type Line = { name: string; isMentor: boolean };
        const byDomain = new Map<string, Line[]>();
        const pushLine = (domainId: string, line: Line) => {
          const list = byDomain.get(domainId) ?? [];
          list.push(line);
          byDomain.set(domainId, list);
        };
        for (const r of roster) {
          pushLine(r.domainId, {
            name: `${r.user.firstName} ${r.user.lastName}`.trim(),
            isMentor: overrideByUser.get(r.user.id) ?? r.level === "P3",
          });
        }
        for (const e of externalRows) {
          pushLine(e.domainId, {
            name: `${e.user.firstName} ${e.user.lastName}`.trim(),
            isMentor: true,
          });
        }
        const domainSections = [...byDomain.entries()]
          .map(([domainId, members]) => ({
            domain: domainNames.get(domainId) ?? "Unassigned domain",
            members: members.sort(
              (a, b) =>
                Number(b.isMentor) - Number(a.isMentor) || a.name.localeCompare(b.name),
            ),
          }))
          .sort((a, b) => a.domain.localeCompare(b.domain));
        const teamBlock =
          domainSections.length > 0
            ? domainSections
                .map(
                  (s) =>
                    `*${s.domain}*\n` +
                    s.members
                      .map((m) => `• ${m.name}${m.isMentor ? " (mentor)" : ""}`)
                      .join("\n"),
                )
                .join("\n\n")
            : "_No confirmed members yet._";
        const repoLines = (project.repoUrls ?? []).map((u) => `• ${u}`);
        const pi = projectTerm?.pi;
        const piLine = pi ? `*PI:* ${`${pi.firstName} ${pi.lastName}`.trim()}\n\n` : "";
        const text =
          `*Welcome to ${project.name} ${cycle.name}!* Here ${
            repoLines.length > 0 ? "are your team and repos" : "is your team"
          } for the term :tada:\n\n` +
          piLine +
          `*Team*\n${teamBlock}` +
          (repoLines.length > 0 ? `\n\n*Repos*\n${repoLines.join("\n")}` : "");
        const welcomeNote = await sendWelcome({
          cycleId: cycle.id,
          projectId: project.id,
          channelId: channelId!,
          text,
          mode: body.slackWelcome,
          actorId,
          announced: roster.length,
        });

        results.slack = {
          status: "ok",
          message: summarize(
            channelNote,
            `${inv.invited} invited`,
            welcomeNote,
            missingMembers > 0 && `${missingMembers} no Slack account`,
          ),
        };
      } catch (err) {
        results.slack = { status: "error", message: slackErrorMessage(err) };
      }
    }
  }

  // ── gmail ────────────────────────────────────────────────────────────────────
  if (selected.has("gmail")) {
    if (!externalFinalizeAllowed()) {
      results.gmail = { status: "skipped", message: EXTERNAL_FINALIZE_SKIP_MESSAGE };
    } else if (!workspaceConfigured()) {
      results.gmail = { status: "skipped", message: "Google Workspace provisioning is not configured." };
    } else {
      try {
        const groupEmail =
          project.teamGroupEmail?.trim() || deriveProjectEmails(project.name).groupEmail;
        const parts: string[] = [];
        const group = await ensureWorkspaceGroup({
          email: groupEmail,
          name: `${project.name} Team`,
        });
        if (group.status === "error") {
          results.gmail = { status: "error", message: `Group: ${group.message}` };
        } else {
          parts.push(
            group.status === "ok"
              ? `${group.email}${group.created ? " (new)" : ""}`
              : `group ${group.message}`,
          );
          if (group.status === "ok" && !project.teamGroupEmail) {
            await updateProjectSettings({
              projectId: project.id,
              actorId,
              isCore: true,
              patch: { teamGroupEmail: group.email },
              request,
            });
          }
          if (group.status === "ok") {
            const roster = await prisma.staffingAssignment.findMany({
              where: {
                staffingCycleId: cycle.id,
                projectId: project.id,
                status: "Confirmed",
              },
              select: { user: { select: { firstName: true, lastName: true, daliEmail: true } } },
            });
            const emails = new Set<string>();
            const missing: string[] = [];
            for (const r of roster) {
              const e = r.user.daliEmail?.trim();
              if (e) emails.add(e);
              else missing.push(`${r.user.firstName} ${r.user.lastName}`);
            }
            let added = 0;
            let already = 0;
            const memberErrors: string[] = [];
            for (const email of emails) {
              const m = await addGroupMember({ groupEmail: group.email, memberEmail: email });
              if (m.status === "error") memberErrors.push(`${email}: ${m.message}`);
              else if (m.added) added++;
              else already++;
            }
            parts.push(`${added} added`);
            if (already > 0) parts.push(`${already} already in`);
            if (missing.length > 0) parts.push(`${missing.length} no DALI email: ${missing.join(", ")}`);
            if (memberErrors.length > 0) parts.push(`failed: ${memberErrors.join("; ")}`);
            results.gmail = {
              status: memberErrors.length > 0 ? "error" : "ok",
              message: summarize(...parts),
            };
          }
        }
      } catch (err) {
        results.gmail = { status: "error", message: slackErrorMessage(err) };
      }
    }
  }

  // ── github ───────────────────────────────────────────────────────────────────
  if (selected.has("github")) {
    const slug = body.githubTeamSlug?.trim() || project.githubTeamSlug;
    if (!externalFinalizeAllowed()) {
      results.github = { status: "skipped", message: EXTERNAL_FINALIZE_SKIP_MESSAGE };
    } else if (!process.env.GITHUB_ORG) {
      results.github = { status: "skipped", message: "GITHUB_ORG not set." };
    } else if (!slug) {
      results.github = { status: "skipped", message: "No team slug set." };
    } else if (!isAllowedTeamSlug(normalizeGithubTeamSlug(slug) ?? "")) {
      results.github = { status: "skipped", message: `Team "${slug}" can't be managed from DALI OS.` };
    } else if (
      (await prisma.project.count({
        where: { id: { not: project.id }, githubTeamSlug: { equals: slug, mode: "insensitive" } },
      })) > 0
    ) {
      results.github = {
        status: "skipped",
        message: `Slug "${slug}" belongs to another project — set a unique one.`,
      };
    } else {
      try {
        const roster = await prisma.staffingAssignment.findMany({
          where: { staffingCycleId: cycle.id, projectId: project.id, status: "Confirmed" },
          select: { user: { select: { firstName: true, lastName: true, githubUsername: true } } },
        });
        const withHandle = new Map<string, string>();
        const missing: string[] = [];
        for (const r of roster) {
          const name = `${r.user.firstName} ${r.user.lastName}`.trim();
          const handle = r.user.githubUsername?.trim();
          if (handle) withHandle.set(handle, name);
          else missing.push(name);
        }
        const team = await ensureTeam(slug);
        // Per-member isolation: one member who can't join (no 2FA on their
        // account, a dead handle) must not strand the rest of the roster.
        const needs2fa: string[] = [];
        const failed: string[] = [];
        for (const [username, name] of withHandle) {
          try {
            await addTeamMember(team.slug, username);
          } catch (err) {
            if (isNo2fa(err)) needs2fa.push(name);
            else failed.push(`${name}: ${slackErrorMessage(err)}`);
          }
        }
        const added = withHandle.size - needs2fa.length - failed.length;
        // Grant the team push on each of the project's repos so confirmed
        // members inherit repo access through their team membership — adding
        // people to the team alone gives them nothing. Add-only, idempotent,
        // per-repo isolation.
        const repoResults = await grantTeamRepos(team.slug, project.repoUrls);
        const reposGranted = repoResults.filter((r) => r.status === "granted").length;
        const repoErrors = repoResults.filter((r) => r.status === "error");
        if (team.slug !== project.githubTeamSlug) {
          await updateProjectSettings({
            projectId: project.id,
            actorId,
            isCore: true,
            patch: { githubTeamSlug: team.slug },
            request,
          });
        }
        results.github = {
          status: failed.length > 0 || repoErrors.length > 0 ? "error" : "ok",
          message: summarize(
            `${team.slug}${team.created ? " (new)" : ""}`,
            `${added} added`,
            reposGranted > 0 && `${reposGranted} repo${reposGranted === 1 ? "" : "s"} granted`,
            missing.length > 0 && `${missing.length} no GitHub username: ${missing.join(", ")}`,
            needs2fa.length > 0 &&
              `${needs2fa.length} must enable two-factor auth on GitHub before they can join: ${needs2fa.join(", ")}`,
            failed.length > 0 && `${failed.length} failed — ${failed.join("; ")}`,
            repoErrors.length > 0 &&
              `${repoErrors.length} repo error${repoErrors.length === 1 ? "" : "s"}: ${repoErrors
                .map((r) => r.message)
                .join("; ")}`,
          ),
        };
      } catch (err) {
        results.github = { status: "error", message: slackErrorMessage(err) };
      }
    }
  }

  await withEvents((tx) =>
    emit(tx, {
      type: "project.staffing.finalized",
      entityId: project.id,
      actor: memberActor(actorId),
      data: { cycleId: cycle.id, automations: Array.from(selected), confirmedCount, droppedCount },
      auditMetadata: { results },
      request,
    }),
  );

  publishCycleChange(cycle.id);

  return { results };
}

async function sendWelcome(args: {
  cycleId: string;
  projectId: string;
  channelId: string;
  text: string;
  mode: SlackWelcomeMode | undefined;
  actorId: string;
  announced: number;
}): Promise<string> {
  const base = {
    channel: "slack_channel" as const,
    slackText: args.text,
    eventType: "staffing.finalize",
    createdByUserId: args.actorId,
  };
  const followUpKey = (kind: "repost" | "edit") =>
    staffingFinalizeWelcomeFollowUpKey(args.cycleId, args.projectId, kind, randomUUID());

  if (args.mode === "edit") {
    const previous = await findLatestStaffingWelcome(args.cycleId, args.projectId);
    if (previous?.slackTs) {
      const edit = await enqueueOutbound({
        ...base,
        target: previous.target,
        slackEditTs: previous.slackTs,
        dedupKey: followUpKey("edit"),
      });
      await drainNow([edit.id]);
      return "welcome edited";
    }
  }

  const first = await enqueueOutbound({
    ...base,
    target: args.channelId,
    dedupKey: staffingFinalizeWelcomeKey(args.cycleId, args.projectId),
  });
  if (!first.deduped) {
    await drainNow([first.id]);
    return `${args.announced} announced`;
  }
  if (!args.mode) return "welcome already posted";

  const repost = await enqueueOutbound({
    ...base,
    target: args.channelId,
    dedupKey: followUpKey("repost"),
  });
  await drainNow([repost.id]);
  return args.mode === "edit"
    ? "earlier welcome can't be edited, posted a new one"
    : "new welcome posted";
}
