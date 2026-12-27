const PEOPLE_LIST_OPERATIONS = new Set(["findMany", "findFirst", "findFirstOrThrow", "count", "aggregate", "groupBy"]);

type Args = { where?: Record<string, unknown> | null } & Record<string, unknown>;

export function isPeopleListOperation(model: string | undefined, operation: string): boolean {
  return (model === "User" || model === "DALIMember") && PEOPLE_LIST_OPERATIONS.has(operation);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdMatch(value: unknown): boolean {
  if (typeof value === "string") return true;
  if (!isRecord(value)) return false;
  return Array.isArray(value.in) || typeof value.equals === "string";
}

function constrainsId(where: unknown, keys: readonly string[]): boolean {
  if (!isRecord(where)) return false;
  if (keys.some((key) => isIdMatch(where[key]))) return true;
  const and = where.AND;
  const clauses = Array.isArray(and) ? and : and === undefined ? [] : [and];
  return clauses.some((clause) => constrainsId(clause, keys));
}

function mentionsKey(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => mentionsKey(item, key));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(([k, v]) => k === key || mentionsKey(v, key));
}

export function withoutServiceUsers(model: "User" | "DALIMember", args?: Args | null): Args {
  const base: Args = args ?? {};
  if (mentionsKey(base.where, "isService")) return base;
  if (constrainsId(base.where, model === "User" ? ["id"] : ["id", "userId"])) return base;
  const exclude = model === "User" ? { isService: false } : { user: { isService: false } };
  return { ...base, where: base.where ? { AND: [base.where, exclude] } : exclude };
}
