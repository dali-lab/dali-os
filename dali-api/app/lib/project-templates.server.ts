// Project templates: capture a project's structure into a reusable blueprint,
// and instantiate a new project from one. The blueprint is stored as JSON on
// ProjectTemplate (no live FK back to the source project). We deliberately do
// NOT clone collab docs (epic/task descriptionDocId) — those are left blank for
// the new project to author; only plain-text descriptions and checklists carry
// over. Sprints are the computed term grid, not stored rows, so they aren't
// captured. Task dates are kept as day offsets from the earliest dated task.

import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { insertProject } from "~/projects/lib/project-create.server";
import { insertTask } from "~/projects/lib/task-create.server";
import { createEpic } from "~/projects/lib/epics.server";
import { createStory } from "~/projects/lib/stories.server";
import type {
  TaskStatus,
  Priority,
  ProjectStatus,
} from "~/generated/prisma/enums";
import { githubTeamSlug } from "~/lib/github-slug";
import { ensureProjectGroup } from "~/lib/groups.server";
import { duplicatePage } from "~/drive/lib/page-copy.server";
import { easternToday, DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { loadBoardSprintContext, snapToBoardSprint } from "~/projects/lib/task-sprint.server";

// ─── Blueprint shape (version 2) ─────────────────────────────────────────────
// Refs (`e0`, …) are blueprint-local ids used to wire tasks→epic without leaking
// real cuids.

export const PROJECT_BLUEPRINT_VERSION = 2;

export interface BlueprintStory {
  ref?: string;
  title: string;
  notes: string | null;
  successMetric: string | null;
  acceptanceCriteria: string | null;
  checklist?: unknown;
  category: string | null;
}

export interface BlueprintEpic {
  ref: string;
  title: string;
  description: string | null;
  stories: BlueprintStory[];
}

export interface BlueprintTask {
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  checklist: unknown;
  epicRef: string | null;
  storyRef?: string | null;
  startOffsetDays?: number | null;
  dueOffsetDays?: number | null;
  // Domains are lab-global, so the id carries over verbatim.
  domainId: string | null;
}

export interface ProjectBlueprint {
  version: number;
  epics: BlueprintEpic[];
  tasks: BlueprintTask[];
}

// ─── Capture ─────────────────────────────────────────────────────────────────

export async function captureProjectBlueprint(projectId: string): Promise<ProjectBlueprint> {
  const [epics, tasks] = await Promise.all([
    prisma.epic.findMany({
      where: { projectId, archivedAt: null },
      orderBy: { position: "asc" },
      include: { stories: { where: { archivedAt: null }, orderBy: { position: "asc" } } },
    }),
    prisma.task.findMany({
      where: { projectId, archivedAt: null },
      orderBy: [{ status: "asc" }, { position: "asc" }],
    }),
  ]);

  const epicRefById = new Map<string, string>();
  epics.forEach((e, i) => epicRefById.set(e.id, `e${i}`));
  const storyRefById = new Map<string, string>();
  epics.flatMap((e) => e.stories).forEach((s, i) => storyRefById.set(s.id, `s${i}`));

  const datedMs = tasks.flatMap((t) =>
    [t.startsAt, t.dueAt].filter((d): d is Date => !!d).map((d) => utcDayMs(d.getTime())),
  );
  const baseMs = datedMs.length > 0 ? Math.min(...datedMs) : null;
  const offsetOf = (d: Date | null) =>
    d && baseMs !== null ? Math.round((utcDayMs(d.getTime()) - baseMs) / DAY_MS) : null;

  return {
    version: PROJECT_BLUEPRINT_VERSION,
    epics: epics.map((e) => ({
      ref: epicRefById.get(e.id)!,
      title: e.title,
      description: e.description,
      stories: e.stories.map((s) => ({
        ref: storyRefById.get(s.id),
        title: s.title,
        notes: s.notes,
        successMetric: s.successMetric,
        acceptanceCriteria: s.acceptanceCriteria,
        checklist: s.checklist ?? null,
        category: s.category,
      })),
    })),
    tasks: tasks.map((t) => ({
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      checklist: t.checklist ?? null,
      epicRef: t.epicId ? (epicRefById.get(t.epicId) ?? null) : null,
      storyRef: t.storyId ? (storyRefById.get(t.storyId) ?? null) : null,
      startOffsetDays: offsetOf(t.startsAt),
      dueOffsetDays: offsetOf(t.dueAt),
      domainId: t.domainId,
    })),
  };
}

export async function captureProjectTemplate(input: {
  projectId: string;
  name: string;
  description?: string | null;
  createdBy: string;
  includeOverviewPage?: boolean;
}): Promise<{ id: string }> {
  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { id: true, iconEmoji: true, overviewPageId: true },
  });
  if (!project) throw new Error("Project not found");

  const blueprint = await captureProjectBlueprint(input.projectId);

  return withEvents(async (tx) => {
    const created = await tx.projectTemplate.create({
      data: {
        name: input.name.trim(),
        description: input.description?.trim() || null,
        iconEmoji: project.iconEmoji,
        blueprint: blueprint as unknown as object,
        overviewSourcePageId: input.includeOverviewPage ? project.overviewPageId : null,
        createdBy: input.createdBy,
      },
      select: { id: true },
    });
    await emit(tx, {
      type: "project_template.created",
      entityId: created.id,
      actor: memberActor(input.createdBy),
      data: { sourceProjectId: input.projectId },
    });
    return created;
  });
}

// ─── Instantiate ─────────────────────────────────────────────────────────────

export async function deleteProjectTemplate(templateId: string, actorId: string): Promise<void> {
  await withEvents(async (tx) => {
    await tx.projectTemplate.delete({ where: { id: templateId } });
    await emit(tx, {
      type: "project_template.deleted",
      entityId: templateId,
      actor: memberActor(actorId),
      data: {},
    });
  });
}

export async function instantiateProjectTemplate(input: {
  templateId: string;
  name: string;
  createdBy: string;
  description?: string | null;
  status?: ProjectStatus;
  iconEmoji?: string | null;
  initialTermId?: string | null;
  partnerOrgId?: string | null;
}): Promise<{ id: string }> {
  const template = await prisma.projectTemplate.findUnique({ where: { id: input.templateId } });
  if (!template) throw new Error("Template not found");
  const blueprint = template.blueprint as unknown as ProjectBlueprint;

  const name = input.name.trim();
  if (!name) throw new Error("A project name is required");

  // Create the project shell (mirrors projects.hub create action), then rebuild
  // its structure in a single transaction so a mid-way failure leaves nothing.
  const project = await withEvents((tx) =>
    insertProject(tx, {
      actor: memberActor(input.createdBy),
      data: {
        name,
        githubTeamSlug: githubTeamSlug(name) || null,
        description: input.description ?? null,
        iconEmoji: input.iconEmoji || template.iconEmoji,
        status: input.status ?? "Active",
        ...(input.initialTermId ? { projectTerms: { create: { termId: input.initialTermId } } } : {}),
        ...(input.partnerOrgId ? { partners: { create: { partnerOrgId: input.partnerOrgId } } } : {}),
      },
    }),
  );

  const termStart = input.initialTermId
    ? (await prisma.term.findUnique({ where: { id: input.initialTermId }, select: { startDate: true } }))?.startDate
    : null;
  const anchorMs = termStart ? utcDayMs(termStart.getTime()) : easternToday();
  const sprintCtx = await loadBoardSprintContext(project.id);

  await withEvents(async (tx) => {
    const epicIdByRef = new Map<string, string>();
    const storyIdByRef = new Map<string, string>();
    for (const [i, e] of blueprint.epics.entries()) {
      const epic = await createEpic(
        {
          projectId: project.id,
          fields: { title: e.title, description: e.description },
          position: i,
          actorId: input.createdBy,
        },
        tx,
      );
      epicIdByRef.set(e.ref, epic.id);
      for (const [si, s] of e.stories.entries()) {
        const story = await createStory(
          {
            epicId: epic.id,
            projectId: project.id,
            fields: {
              title: s.title,
              notes: s.notes,
              successMetric: s.successMetric,
              acceptanceCriteria: s.acceptanceCriteria,
              category: s.category,
            },
            checklist: s.checklist,
            position: si,
            actorId: input.createdBy,
          },
          tx,
        );
        if (s.ref) storyIdByRef.set(s.ref, story.id);
      }
    }

    const posByStatus = new Map<string, number>();
    for (const t of blueprint.tasks) {
      const dated = t.dueOffsetDays != null || t.startOffsetDays != null;
      const status: TaskStatus = dated ? "Todo" : "Backlog";
      const pos = posByStatus.get(status) ?? 0;
      posByStatus.set(status, pos + 1);
      const storyId = t.storyRef ? (storyIdByRef.get(t.storyRef) ?? null) : null;
      const at = (offset: number | null | undefined) =>
        offset == null ? null : new Date(anchorMs + offset * DAY_MS);
      const dueAt = at(t.dueOffsetDays);
      const startsAt = at(t.startOffsetDays);
      const when = dueAt ?? startsAt;
      const sprintStart = when && sprintCtx ? snapToBoardSprint(sprintCtx, when.getTime()) : null;
      await insertTask(tx, {
        actor: memberActor(input.createdBy),
        data: {
          projectId: project.id,
          title: t.title,
          description: t.description,
          status,
          priority: t.priority,
          position: pos,
          checklist: (t.checklist ?? undefined) as object | undefined,
          epicId: t.epicRef ? (epicIdByRef.get(t.epicRef) ?? null) : null,
          storyId,
          dueAt,
          startsAt,
          dueAtDefault: false,
          sprintStartsOn: sprintStart === null ? null : new Date(sprintStart),
          domainId: t.domainId,
          createdById: input.createdBy,
        },
      });
    }
  });

  // Optional: seed the Overview page from the template's source page.
  if (template.overviewSourcePageId) {
    try {
      const overview = await duplicatePage({
        sourcePageId: template.overviewSourcePageId,
        createdById: input.createdBy,
        titleOverride: name,
        workspaceTypeOverride: "Project",
        workspaceIdOverride: project.id,
        parentPageIdOverride: null,
      });
      await prisma.project.update({
        where: { id: project.id },
        data: { overviewPageId: overview.id },
      });
    } catch {
      // Non-fatal: the project still exists without a seeded overview.
    }
  }

  await ensureProjectGroup(project.id, project.name);
  return { id: project.id };
}
