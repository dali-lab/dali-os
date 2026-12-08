export const LAB_SERVERS = [
  { id: "lab-1", label: "Lab 1" },
  { id: "lab-2", label: "Lab 2" },
] as const;

export type LabServerId = (typeof LAB_SERVERS)[number]["id"];

export const SERVER_CAPACITY = 20;

export function isLabServerId(value: unknown): value is LabServerId {
  return LAB_SERVERS.some((s) => s.id === value);
}

export type ServerStatus = "open" | "busy" | "full";

export function serverStatus(count: number): ServerStatus {
  if (count >= SERVER_CAPACITY) return "full";
  if (count >= SERVER_CAPACITY * 0.5) return "busy";
  return "open";
}
