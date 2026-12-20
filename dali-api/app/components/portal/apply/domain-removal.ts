export type DomainRemoval = "blocked" | "confirm" | "allowed";

export function domainRemoval(args: { hasDraft: boolean; remainingCount: number; submitted: boolean }): DomainRemoval {
  if (args.hasDraft && args.remainingCount === 0) return "blocked";
  return args.submitted ? "confirm" : "allowed";
}
