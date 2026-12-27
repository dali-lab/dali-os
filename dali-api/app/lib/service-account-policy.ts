export type ServiceAccountPolicy = "member_read" | "project" | "public_site";

export function policyLabel(policy: ServiceAccountPolicy, projectName: string | null): string {
  if (policy === "member_read") return "Member · Read";
  if (policy === "public_site") return "Public site";
  return `Project · ${projectName ?? "Unknown"}`;
}
