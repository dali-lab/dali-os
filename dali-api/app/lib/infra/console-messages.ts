// The plain toast text for the console's bulk actions. Client-safe.

type Result = { ok: boolean; reply: Record<string, unknown> };
type Failure = { name: string; reason: string };

export type BulkOutcome = { message: string; variant: "success" | "error" };

function nameList(names: string[], max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/** One toast for a bulk delete sent in chunks, with the items that failed and why. */
export function bulkDeleteOutcome(
  noun: { one: string; many: string },
  scope: string | null,
  chunks: { names: string[]; result: Result | undefined }[],
): BulkOutcome {
  let done = 0;
  let total = 0;
  const failed: Failure[] = [];
  for (const { names, result } of chunks) {
    total += names.length;
    const reply = result?.reply ?? {};
    if (result?.ok && typeof reply.done === "number") {
      done += reply.done;
      failed.push(...((reply.failed as Failure[] | undefined) ?? []));
    } else {
      const reason = typeof reply.error === "string" ? reply.error : "Something went wrong. Try again.";
      failed.push(...names.map((name) => ({ name, reason })));
    }
  }
  const label = scope ? `${scope} ${noun.many}` : noun.many;
  if (failed.length === 0) {
    return { message: `Deleted ${done} ${scope ? `${scope} ` : ""}${done === 1 ? noun.one : noun.many}`, variant: "success" };
  }
  const reasons = [...new Set(failed.map((f) => f.reason))];
  const detail =
    reasons.length === 1
      ? `${nameList(failed.map((f) => f.name))}. ${reasons[0]}`
      : failed
          .slice(0, 3)
          .map((f) => `${f.name} (${f.reason.replace(/\.$/, "")})`)
          .join(", ") + (failed.length > 3 ? ` and ${failed.length - 3} more` : "");
  return {
    message: `${done} of ${total} ${label} deleted. ${failed.length} couldn't be deleted: ${detail}`,
    variant: "error",
  };
}

export function vaultAddOutcome(results: Result[], projects: string[]): BulkOutcome {
  const added = results.reduce((a, r) => a + (r.ok ? Number(r.reply.added ?? 0) : 0), 0);
  const failedProjects = projects.filter((_, i) => !results[i]?.ok);
  if (failedProjects.length === 0) {
    return { message: added === 1 ? "Added 1 person to their group" : `Added ${added} people to their groups`, variant: "success" };
  }
  return {
    message: `Added ${added} ${added === 1 ? "person" : "people"}. The ${nameList(failedProjects)} ${failedProjects.length === 1 ? "group wasn't" : "groups weren't"} updated.`,
    variant: "error",
  };
}
