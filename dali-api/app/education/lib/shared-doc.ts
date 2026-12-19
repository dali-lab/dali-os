export function isSharedDocLive(
  offering: { status: string; closedOutAt: Date | null } | null,
): boolean {
  return offering?.status === "Published" && offering.closedOutAt === null;
}
