import type { Route } from "./+types/api.infra.setup";
import { z } from "zod";
import { parseJson } from "~/lib/validate";
import { logAuditEvent } from "~/lib/audit";
import { infraCryptoConfigured } from "~/lib/infra/crypto.server";
import { saveFlyOrgToken, verifyFlyOrgToken } from "~/lib/infra/fly-org.server";
import * as fly from "~/lib/infra/fly.server";
import * as neon from "~/lib/infra/neon.server";
import { getFlyWriteTokenForOrg } from "~/lib/infra/project-infra.server";
import { isFlyAppProtected } from "~/lib/infra/guard.server";
import { listProvisionTargets } from "~/lib/infra/provision.server";
import { requireSetupAccess } from "~/lib/infra/setup/access.server";
import { plainSetupError, SetupStepError } from "~/lib/infra/setup/errors.server";
import { getSetupFormOptions } from "~/lib/infra/setup/form-options.server";
import { listSetupTemplates } from "~/lib/infra/setup/github.server";
import {
  SetupConflictError,
  cancelRun,
  executeRun,
  getRunView,
  refreshRun,
  removeCreated,
  resumeRun,
  retryStep,
  skipStep,
  startSetupRun,
} from "~/lib/infra/setup/run.server";
import {
  FLY_APP_NAME,
  FLY_ORG_SLUG,
  REPO_NAME,
  SETUP_STEP_KEYS,
  SIZE_PRESETS,
  type SetupOptions,
} from "~/lib/infra/setup/types";
import { logError } from "~/lib/log.server";

const Options = z.object({
  database: z.object({ orgId: z.string().min(1), name: z.string().trim().min(1).max(128), stagingBranch: z.boolean() }).optional(),
  app: z
    .object({
      orgSlug: z.string().regex(FLY_ORG_SLUG),
      name: z.string().regex(FLY_APP_NAME),
      size: z.enum(SIZE_PRESETS.map((p) => p.key) as [string, ...string[]]),
    })
    .optional(),
  repo: z.object({ template: z.string().max(100), name: z.string().regex(REPO_NAME), teamAccess: z.boolean() }).optional(),
  connect: z.boolean(),
});

const StepKey = z.enum(SETUP_STEP_KEYS);

const Body = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("start"), projectId: z.string().min(1), options: Options, flyToken: z.string().trim().min(1).optional() }),
  z.object({ intent: z.literal("check"), projectId: z.string().min(1), orgSlug: z.string().optional(), token: z.string().trim().optional(), appName: z.string().optional() }),
  z.object({ intent: z.literal("cancel"), runId: z.string().min(1) }),
  z.object({ intent: z.literal("resume"), runId: z.string().min(1) }),
  z.object({ intent: z.literal("remove"), runId: z.string().min(1) }),
  z.object({ intent: z.literal("retry"), runId: z.string().min(1), step: StepKey }),
  z.object({ intent: z.literal("skip"), runId: z.string().min(1), step: StepKey }),
]);

const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function loader({ request }: Route.LoaderArgs) {
  const access = await requireSetupAccess(request);
  if (access instanceof Response) return access;
  const url = new URL(request.url);
  const view = url.searchParams.get("view");
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const runId = url.searchParams.get("runId") ?? undefined;
  try {
    if (view === "options") {
      if (!projectId) return bad("projectId is required");
      const options = await getSetupFormOptions(projectId);
      return options ? Response.json({ options }) : bad("Unknown project", 404);
    }
    if (view === "templates") {
      return Response.json({ templates: await listSetupTemplates() });
    }
    if (view === "run") {
      if (!projectId && !runId) return bad("projectId or runId is required");
      const current = await getRunView({ projectId, runId });
      if (current && current.status === "running" && !current.executing) {
        await refreshRun(current.id);
        return Response.json({ run: await getRunView({ runId: current.id }) });
      }
      return Response.json({ run: current });
    }
  } catch (err) {
    logError("infra.setup.loader", err, { view });
    return bad(plainSetupError(err), 502);
  }
  return bad("Unknown view");
}

async function checkAppName(token: string, name: string): Promise<string | null> {
  if (!FLY_APP_NAME.test(name)) return "App names use lowercase letters, numbers and hyphens, 3 to 63 characters.";
  if (isFlyAppProtected(name)) return "That name belongs to a protected DALI OS app.";
  try {
    const found = await fly.lookupApp(token, name);
    return found.exists ? "Another Fly app already uses this name." : null;
  } catch {
    return null;
  }
}

export async function action({ request }: Route.ActionArgs) {
  const access = await requireSetupAccess(request, "change");
  if (access instanceof Response) return access;
  const parsed = await parseJson(request, Body);
  if (parsed instanceof Response) return parsed;
  const actor = { userId: access.userId, request };

  try {
    switch (parsed.intent) {
      case "check": {
        const out: {
          token?: { ok: boolean; error?: string; orgSlug: string };
          name?: { ok: boolean; error?: string; appName: string };
        } = {};
        let token: string | null = null;
        if (parsed.orgSlug && FLY_ORG_SLUG.test(parsed.orgSlug)) {
          if (parsed.token) {
            const check = await verifyFlyOrgToken(parsed.token, parsed.orgSlug);
            out.token = check.ok ? { ok: true, orgSlug: parsed.orgSlug } : { ok: false, error: check.error, orgSlug: parsed.orgSlug };
            token = check.ok ? parsed.token : null;
          } else {
            token = await getFlyWriteTokenForOrg(parsed.orgSlug);
          }
        }
        if (parsed.appName !== undefined) {
          if (!FLY_APP_NAME.test(parsed.appName) || isFlyAppProtected(parsed.appName)) {
            out.name = { ok: false, error: (await checkAppName("", parsed.appName)) ?? undefined, appName: parsed.appName };
          } else if (token) {
            const error = await checkAppName(token, parsed.appName);
            out.name = error ? { ok: false, error, appName: parsed.appName } : { ok: true, appName: parsed.appName };
          }
        }
        return Response.json(out);
      }
      case "start": {
        const { options: raw, projectId, flyToken } = parsed;
        const options = raw as SetupOptions;
        if (options.database) {
          if (!neon.neonConfigured()) return bad("Neon isn't connected to DALI OS yet.", 400);
          const targets = await listProvisionTargets();
          if (!targets.neonOrgs.includes(options.database.orgId)) return bad("That Neon organization isn't one DALI OS knows.");
        }
        if (options.repo) {
          if (!process.env.GITHUB_ORG) return bad("GitHub isn't connected to DALI OS yet.");
          if (options.repo.template) {
            const templates = await listSetupTemplates();
            if (!templates.some((t) => t.name === options.repo!.template)) return bad("That template isn't in the lab's template list.");
          }
        }
        if (options.app) {
          if (isFlyAppProtected(options.app.name)) return bad("That name belongs to a protected DALI OS app.");
          let token = await getFlyWriteTokenForOrg(options.app.orgSlug);
          if (flyToken) {
            if (!infraCryptoConfigured()) return bad("Fly tokens can't be stored until INFRA_SECRET_KEY is set.", 503);
            const check = await verifyFlyOrgToken(flyToken, options.app.orgSlug);
            if (!check.ok) return bad(check.error, check.status);
            const { replaced } = await saveFlyOrgToken(options.app.orgSlug, flyToken, access.userId);
            await logAuditEvent({
              action: "infra.fly.org.link",
              userId: access.userId,
              targetId: options.app.orgSlug,
              metadata: { projectId, apps: check.apps, replacedToken: replaced, viaSetup: true },
              request,
            });
            token = flyToken;
          }
          if (!token) return bad(`DALI OS has no Fly token for ${options.app.orgSlug}. An org token is needed first.`);
          const nameError = await checkAppName(token, options.app.name);
          if (nameError) return bad(nameError, 409);
        }
        const runId = await startSetupRun({ projectId, userId: access.userId, options, request });
        await executeRun(runId);
        return Response.json({ ok: true, run: await getRunView({ runId }) });
      }
      case "cancel":
        await cancelRun(parsed.runId, actor);
        return Response.json({ ok: true, run: await getRunView({ runId: parsed.runId }) });
      case "resume":
        await resumeRun(parsed.runId, actor);
        return Response.json({ ok: true, run: await getRunView({ runId: parsed.runId }) });
      case "retry":
        await retryStep(parsed.runId, parsed.step, actor);
        return Response.json({ ok: true, run: await getRunView({ runId: parsed.runId }) });
      case "skip":
        await skipStep(parsed.runId, parsed.step, actor);
        return Response.json({ ok: true, run: await getRunView({ runId: parsed.runId }) });
      case "remove": {
        const results = await removeCreated(parsed.runId, actor);
        return Response.json({ ok: results.every((r) => r.ok), results, run: await getRunView({ runId: parsed.runId }) });
      }
    }
  } catch (err) {
    if (err instanceof SetupConflictError) return bad(err.message, 409);
    if (err instanceof SetupStepError) return bad(err.message);
    logError("infra.setup.action", err, { intent: parsed.intent });
    return bad(plainSetupError(err), 502);
  }
}
