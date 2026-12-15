export type PiPerson = { userId: string; name: string };

export function piSelectOptions(
  pi: PiPerson | null,
  coreMembers: PiPerson[],
): { value: string; label: string }[] {
  return [
    { value: "", label: "No PI" },
    ...(pi && !coreMembers.some((m) => m.userId === pi.userId)
      ? [{ value: pi.userId, label: pi.name }]
      : []),
    ...coreMembers.map((m) => ({ value: m.userId, label: m.name })),
  ];
}
