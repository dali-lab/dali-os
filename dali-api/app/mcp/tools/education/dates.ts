import { McpInvalidError } from "../../registry";

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

export function isoDatetime(raw: string, field: string): string {
  const value = raw.trim();
  if (!ISO_DATETIME.test(value)) throw new McpInvalidError(`${field} is not a valid date: ${raw}`);
  return value.replace(/^(.{10})[t ]/, "$1T").replace(/\s+/g, "");
}
