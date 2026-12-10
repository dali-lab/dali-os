import { describe, it, expect, vi } from "vitest";
import { prisma as typedPrisma, SCHEMA_MODELS } from "~/lib/__mocks__/db.server";

const prisma = typedPrisma as unknown as Record<string, any>;

describe("shared Prisma mock", () => {
  it("reads every model from the schema", () => {
    expect(SCHEMA_MODELS.size).toBeGreaterThan(100);
    expect(SCHEMA_MODELS.has("user")).toBe(true);
    expect(SCHEMA_MODELS.has("dALIMember")).toBe(true);
  });

  it("stubs a model method nobody listed, and returns the same stub every time", () => {
    const model = [...SCHEMA_MODELS].find((m) => !(m in prisma))!;
    expect(model).toBeDefined();
    const first = prisma[model].findMany;
    expect(vi.isMockFunction(first)).toBe(true);
    expect(prisma[model].findMany).toBe(first);
  });

  it("adds an unlisted method to a listed model", () => {
    expect(vi.isMockFunction(prisma.user.aggregate)).toBe(true);
  });

  it("keeps listed defaults", async () => {
    await expect(prisma.userEmail.findMany()).resolves.toEqual([]);
  });

  it("leaves unknown models, unknown methods and client $ keys undefined", () => {
    expect(prisma.notAModel).toBeUndefined();
    expect(prisma.user.notAMethod).toBeUndefined();
    expect(prisma.$connect).toBeUndefined();
    expect(prisma.$disconnect).toBeUndefined();
  });

  it("is not mistaken for a promise when awaited", async () => {
    expect(prisma.then).toBeUndefined();
    expect(prisma.user.then).toBeUndefined();
    await expect(Promise.resolve(prisma)).resolves.toBe(prisma);
  });

  it("copies created stubs when spread into a transaction client", () => {
    const fn = prisma.user.findFirst;
    const tx = { ...prisma };
    expect(tx.user.findFirst).toBe(fn);
  });

  it("lets a test replace a model or method", () => {
    const original = prisma.user.count;
    const replacement = vi.fn();
    prisma.user.count = replacement;
    expect(prisma.user.count).toBe(replacement);
    prisma.user.count = original;
  });

  it("does not create stubs when Vitest compares or prints it", () => {
    const before = Object.keys(prisma).length;
    expect(prisma).not.toEqual({});
    expect(Object.keys(prisma)).toHaveLength(before);
  });
});
