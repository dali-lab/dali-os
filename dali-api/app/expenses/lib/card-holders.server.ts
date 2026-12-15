import { resolveGroupMembers } from "~/lib/groups.server";

export async function cardHolderIds(card: { ownerId: string; holderIds: string[]; holderGroupIds: string[] }): Promise<string[]> {
  const groupMembers = (await Promise.all(card.holderGroupIds.map(resolveGroupMembers))).flat();
  return [...new Set([card.ownerId, ...card.holderIds, ...groupMembers])];
}
