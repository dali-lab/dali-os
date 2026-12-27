// Plain copy for provider failures. The raw provider text (paths, JSON bodies)
// goes to the log; members and Core only see these lines. Matches by error name
// and status so it needs no provider imports.

type Failure = { name?: string; status?: number; message?: string };

export const INFRA_ERROR = {
  flyToken: "Fly didn't accept the org token. Paste a new one to continue.",
  nameTaken: "That app name is already taken. Try another.",
  busy: "The provider is busy. Try again in a moment.",
  capacity: "Fly doesn't have room for that right now. Try again in a few minutes.",
  branchHasChildren: "Neon didn't delete it because other branches were made from it.",
  computeRunning: "Neon didn't delete it because its compute is running.",
  quotaReached: "The database reached its monthly limit. Raise the limit to restart it.",
  neonRejected: "Neon didn't accept the request.",
  neonFailed: "Neon couldn't finish that change.",
  generic: "Something went wrong. Try again.",
} as const;

export function plainInfraError(err: unknown): string {
  const e = (err ?? {}) as Failure;
  const text = e.message ?? "";
  if (e.name === "VaultwardenError") return text || INFRA_ERROR.generic;
  if (e.name === "NeonOperationError") return INFRA_ERROR.neonFailed;
  if (e.name === "FlyApiError") {
    if (e.status === 401 || e.status === 403) return INFRA_ERROR.flyToken;
    if (e.status === 422 && text.includes("name_taken")) return INFRA_ERROR.nameTaken;
    if (/capacity|no (available )?(capacity|host)|insufficient resources|could not reserve/i.test(text)) return INFRA_ERROR.capacity;
    if (e.status === 429 || (e.status ?? 0) >= 500) return INFRA_ERROR.busy;
  }
  if (e.name === "NeonApiError") {
    if (e.status === 423) return INFRA_ERROR.quotaReached;
    if (e.status === 401 || e.status === 403) return INFRA_ERROR.neonRejected;
    if (e.status === 429 || (e.status ?? 0) >= 500) return INFRA_ERROR.busy;
    if (e.status === 422 && /child|children|has branches/i.test(text)) return INFRA_ERROR.branchHasChildren;
    if (/running|active (compute|endpoint)/i.test(text) && (e.status === 409 || e.status === 422 || e.status === 412)) return INFRA_ERROR.computeRunning;
  }
  return INFRA_ERROR.generic;
}
