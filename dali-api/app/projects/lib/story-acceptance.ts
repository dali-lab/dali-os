import { CHECKLIST_MAX_ITEMS, CHECKLIST_MAX_TEXT, type ChecklistItem } from "./task-checklist";

const LIST_MARKER = /^(?:[-*•+](?:\s+|$)|\d+[.)](?:\s+|$))?(?:\[[ xX]?\](?:\s+|$))?/;

export function splitAcceptanceCriteria(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim().replace(LIST_MARKER, "").trim().slice(0, CHECKLIST_MAX_TEXT))
    .filter((line) => line.length > 0);
}

export function readStoryChecklist(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return [];
  const out: ChecklistItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    if (typeof o.text !== "string" || o.text.trim() === "") continue;
    out.push({ text: o.text, done: o.done === true });
  }
  return out;
}

export function appendAcceptanceCriteria(
  existing: unknown,
  criteria: string | null | undefined,
): ChecklistItem[] {
  const items = readStoryChecklist(existing);
  const seen = new Set(items.map((it) => it.text.trim().toLowerCase()));
  for (const text of splitAcceptanceCriteria(criteria)) {
    if (items.length >= CHECKLIST_MAX_ITEMS) break;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ text, done: false });
  }
  return items;
}
