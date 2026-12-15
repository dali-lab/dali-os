import type { Route } from "./+types/api.jobs.$name";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { parseJson } from "~/lib/validate";
import { logAuditEvent } from "~/lib/audit";
import { jobByName, type JobDefinition } from "~/jobs/registry";
import { runJob } from "~/jobs/runner.server";

const PatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    intervalMinutes: z.number().int().min(1).max(10080).optional(),
    settings: z.record(z.string(), z.number()).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
const PostSchema = z.object({ action: z.literal("run") });

// Reject unknown keys and out-of-range values rather than silently clamping —
// the panel should never produce them, so a mismatch is a bug worth surfacing.
function validateSettings(
  def: JobDefinition,
  settings: Record<string, number>,
): string | null {
  const defs = new Map((def.settings ?? []).map((s) => [s.key, s]));
  for (const [key, value] of Object.entries(settings)) {
    const sd = defs.get(key);
    if (!sd) return `Unknown setting "${key}"`;
    if (!Number.isFinite(value) || value < sd.min || value > sd.max) {
      return `"${sd.label}" must be between ${sd.min} and ${sd.max}`;
    }
  }
  return null;
}

const HISTORY_LIMIT = 20;

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub))) return forbidden(request);

  const name = params.name!;
  if (!jobByName(name)) {
    return Response.json({ error: "Unknown job" }, { status: 404 });
  }
  const runs = await prisma.jobRun.findMany({
    where: { jobName: name },
    orderBy: { startedAt: "desc" },
    take: HISTORY_LIMIT,
    select: {
      id: true,
      trigger: true,
      status: true,
      startedAt: true,
      durationMs: true,
      items: true,
      failed: true,
      note: true,
      error: true,
    },
  });
  return Response.json({ runs });
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub))) return forbidden(request);

  const name = params.name!;
  const def = jobByName(name);
  if (!def) {
    return Response.json({ error: "Unknown job" }, { status: 404 });
  }

  if (request.method === "PATCH") {
    const parsed = await parseJson(request, PatchSchema);
    if (parsed instanceof Response) return parsed;

    if (parsed.settings) {
      const settingsError = validateSettings(def, parsed.settings);
      if (settingsError) {
        return Response.json({ error: settingsError }, { status: 400 });
      }
    }

    await prisma.scheduledJob.update({
      where: { name },
      data: {
        ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
        ...(parsed.intervalMinutes !== undefined
          ? { intervalMinutes: parsed.intervalMinutes }
          : {}),
        ...(parsed.settings !== undefined ? { settings: parsed.settings } : {}),
      },
    });
    await logAuditEvent({
      action: "jobs.toggle",
      userId: auth.user.sub,
      targetId: name,
      metadata: {
        ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
        ...(parsed.intervalMinutes !== undefined
          ? { intervalMinutes: parsed.intervalMinutes }
          : {}),
        ...(parsed.settings !== undefined ? { settings: parsed.settings } : {}),
      },
      request,
    });
    return Response.json({ ok: true });
  }

  if (request.method === "POST") {
    const parsed = await parseJson(request, PostSchema);
    if (parsed instanceof Response) return parsed;

    const result = await runJob(name, { force: true });
    await logAuditEvent({
      action: "jobs.run",
      userId: auth.user.sub,
      targetId: name,
      metadata: { ran: result.ran, error: result.error ?? null },
      request,
    });
    if (!result.ran) {
      return Response.json({ ok: false, error: result.error }, { status: 409 });
    }
    return Response.json({ ok: true, error: result.error ?? null });
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
}
