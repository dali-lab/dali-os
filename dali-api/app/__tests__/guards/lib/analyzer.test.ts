import { describe, expect, it } from "vitest";
import { firstGate, handlerAccess, strongest } from "./access";
import { parseAppFile } from "./source";
import { userRelationFields, wholeUserRows } from "./user-relations";
import ts from "typescript";

const FIXTURES = "__tests__/guards/fixtures";

function tiers(file: string, kind: "loader" | "action") {
  const access = handlerAccess(`${FIXTURES}/${file}`, kind);
  if (!access) throw new Error(`${file} has no ${kind}`);
  return access.tiers;
}

describe("route handler analysis", () => {
  it("reads a handler that only calls requireAuth as signed in and nothing more", () => {
    expect(tiers("route-signed-in-only.ts", "loader")).toEqual(["authenticated"]);
    expect(tiers("route-signed-in-only.ts", "action")).toEqual(["authenticated"]);
  });

  it("does not credit a helper that only tailors the response with a role check", () => {
    const access = handlerAccess(`${FIXTURES}/route-signed-in-only.ts`, "loader")!;
    expect(access.reach.calls.has("tailorFixturePage")).toBe(true);
    expect(access.reach.calls.has("isCore")).toBe(false);
  });

  it("reads a handler with no helper as unguarded, and one that touches no app code as static", () => {
    expect(tiers("route-no-guard.ts", "loader")).toEqual([]);
    expect(strongest(tiers("route-no-guard.ts", "loader"))).toBe("none");
    expect(tiers("route-no-guard.ts", "action")).toEqual(["static"]);
  });

  it("follows local helpers and reports the check made first", () => {
    const access = handlerAccess(`${FIXTURES}/route-guarded.ts`, "loader")!;
    expect(access.tiers).toEqual(["authenticated", "core", "admin"]);
    expect(firstGate(access.reach)).toBe("core");
  });

  it("reads getUserRoles fields as role checks", () => {
    const access = handlerAccess(`${FIXTURES}/route-guarded.ts`, "action")!;
    expect(access.tiers).toEqual(["authenticated", "admin"]);
    expect(firstGate(access.reach)).toBe("admin");
  });

  it("follows an imported helper that resolves the session itself, and a re-exported handler", () => {
    expect(tiers("route-delegating.ts", "loader")).toEqual(["authenticated", "core"]);
    expect(tiers("route-delegating.ts", "action")).toEqual(["authenticated", "admin"]);
  });

  it("reads a shared-secret header check", () => {
    expect(tiers("route-secret.ts", "action")).toEqual(["secret"]);
  });

  it("returns null for a module with no such handler", () => {
    expect(handlerAccess(`${FIXTURES}/route-secret.ts`, "loader")).toBeNull();
    expect(parseAppFile(`${FIXTURES}/route-secret.ts`).statements.length).toBeGreaterThan(0);
  });
});

describe("whole user row detection", () => {
  const relations = userRelationFields(`
    model User {
      id String @id
      posts Post[]
    }
    model Post {
      id       String @id
      authorId String
      author   User   @relation(fields: [authorId], references: [id])
      editors  User[]
      reviewer User?
      title    String
      tags     Tag[]
    }
  `);
  const scan = (code: string) =>
    wholeUserRows(ts.createSourceFile("x.ts", code, ts.ScriptTarget.Latest, true), relations).map((hit) => hit.relation);

  it("finds the relation fields that point at User", () => {
    expect([...relations].sort()).toEqual(["author", "editors", "reviewer"]);
  });

  it("flags a relation loaded whole", () => {
    expect(scan("prisma.post.findMany({ include: { author: true } })")).toEqual(["author"]);
    expect(scan("prisma.post.findMany({ select: { title: true, editors: true } })")).toEqual(["editors"]);
    expect(scan("prisma.post.findMany({ include: { reviewer: { include: { posts: true } } } })")).toEqual(["reviewer"]);
    expect(scan("const POST_INCLUDE = { author: true };")).toEqual(["author"]);
  });

  it("passes a relation narrowed with select, a count, a filter and other relations", () => {
    expect(scan("prisma.post.findMany({ include: { author: { select: { id: true } } } })")).toEqual([]);
    expect(scan("prisma.post.findMany({ include: { _count: { select: { editors: true } } } })")).toEqual([]);
    expect(scan("prisma.post.findMany({ where: { author: { is: { id } } }, include: { tags: true } })")).toEqual([]);
  });
});
