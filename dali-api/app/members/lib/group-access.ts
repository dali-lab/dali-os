export type EditableGroup = {
  type: "Static" | "Dynamic";
  systemKey: string | null;
  staticMemberIds: string[];
  createdById?: string | null;
};

export function canEditGroup(
  group: EditableGroup,
  viewer: { userId: string; manageAll: boolean },
): boolean {
  if (group.type !== "Static" || group.systemKey !== null) return false;
  return (
    viewer.manageAll ||
    group.createdById === viewer.userId ||
    group.staticMemberIds.includes(viewer.userId)
  );
}
