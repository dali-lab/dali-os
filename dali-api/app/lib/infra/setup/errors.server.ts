import { FlyApiError } from "~/lib/infra/fly.server";
import { NeonApiError, NeonOperationError } from "~/lib/infra/neon.server";
import { ProtectedResourceError } from "~/lib/infra/guard.server";
import { InfraLinkError } from "~/lib/infra/link-guard.server";

export class SetupStepError extends Error {
  link?: { label: string; href: string };
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SetupStepError";
  }
}

export const GENERIC_STEP_ERROR = "This step failed for a reason DALI OS doesn't recognize. The details are in the server log.";

function httpStatus(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

export function isFlyNameTaken(err: unknown): boolean {
  return err instanceof FlyApiError && err.status === 422 && /name_taken|already (been )?taken|already exists/i.test(err.message);
}

export function isFlyTokenRejected(err: unknown): boolean {
  return err instanceof FlyApiError && (err.status === 401 || err.status === 403);
}

export function isGitHubPermissionError(err: unknown): boolean {
  const status = httpStatus(err);
  return (status === 403 || status === 401) && err instanceof Error && /not accessible by integration|permission|must have/i.test(err.message);
}

export function githubPermissionMessage(permission: string): string {
  return `The DALI OS GitHub App is missing the ${permission} permission. An organization owner can grant it in the app's settings.`;
}

/** Plain, calm message for the run panel. The raw provider text never leaves the server log. */
export function plainSetupError(err: unknown, ctx: { orgSlug?: string; appName?: string } = {}): string {
  if (err instanceof SetupStepError) return err.message;
  if (err instanceof ProtectedResourceError || err instanceof InfraLinkError) return err.message;
  if (err instanceof FlyApiError) {
    if (isFlyNameTaken(err)) return `Another Fly app already uses the name ${ctx.appName ?? "you chose"}, so setup needs a different name.`;
    if (isFlyTokenRejected(err)) {
      return `Fly didn't accept the org token${ctx.orgSlug ? ` for ${ctx.orgSlug}` : ""}. A new token can be pasted on the infrastructure page.`;
    }
    if (/capacity|no (available )?(capacity|host)|insufficient resources/i.test(err.message)) {
      return "Fly doesn't have room for the machine in Virginia right now. The step can be retried in a few minutes.";
    }
    if (err.status === 422 && /ip_assign|ip address|shared_v4|v6/i.test(err.message)) {
      return "Fly couldn't give the app an address, which usually means the Fly org's billing isn't linked yet.";
    }
    if (err.status === 429) return "Fly is limiting requests right now. The step can be retried in a minute.";
    if (err.status >= 500) return "Fly had a problem on its side. The step can be retried in a minute.";
  }
  if (err instanceof NeonOperationError) return "Neon couldn't finish the change.";
  if (err instanceof NeonApiError) {
    if (err.status === 401 || err.status === 403) return "Neon didn't accept the DALI OS key, so an admin needs to check INFRA_NEON_API_KEY.";
    if (err.status === 423) return "The Neon database is stopped because it reached its limit.";
    if (err.status === 429) return "Neon is limiting requests right now. The step can be retried in a minute.";
    if (err.status >= 500) return "Neon had a problem on its side. The step can be retried in a minute.";
  }
  const status = httpStatus(err);
  if (status === 422 && err instanceof Error && /name already exists|already exists/i.test(err.message)) {
    return "A GitHub repository with that name already exists, so setup needs a different name.";
  }
  if (status === 404) return "GitHub couldn't find the template or the repo, or the DALI OS GitHub App can't see them.";
  if (status === 429 || (status === 403 && err instanceof Error && /rate limit/i.test(err.message))) {
    return "GitHub is limiting requests right now. The step can be retried in a minute.";
  }
  return GENERIC_STEP_ERROR;
}
