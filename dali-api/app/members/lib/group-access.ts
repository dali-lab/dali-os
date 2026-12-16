export type EditableGroup = {
  type: "Static" | "Dynamic";
  systemKey: string | null;
  staticMemberIds: string[];
};

export function canEditGroup(
  group: EditableGroup,
  viewer: { userId: string; manageAll: boolean },
): boolean {
  if (group.type !== "Static" || group.systemKey !== null) return false;
  return viewer.manageAll || group.staticMemberIds.includes(viewer.userId);
}
