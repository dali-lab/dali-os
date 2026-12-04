const PEOPLE_LIST_OPERATIONS = new Set(["findMany", "findFirst", "count", "aggregate", "groupBy"]);

type Args = { where?: Record<string, unknown> | null } & Record<string, unknown>;

export function isPeopleListOperation(model: string | undefined, operation: string): boolean {
  return (model === "User" || model === "DALIMember") && PEOPLE_LIST_OPERATIONS.has(operation);
}

export function withoutServiceUsers(model: "User" | "DALIMember", args?: Args | null): Args {
  const base: Args = args ?? {};
  if (base.where && JSON.stringify(base.where).includes('"isService"')) return base;
  const exclude = model === "User" ? { isService: false } : { user: { isService: false } };
  return { ...base, where: base.where ? { AND: [base.where, exclude] } : exclude };
}
