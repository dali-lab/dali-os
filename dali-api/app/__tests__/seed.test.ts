import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("a seeded application that was submitted stamps when each of its domains was", () => {
  const seed = readFileSync(new URL("../../prisma/seed.ts", import.meta.url), "utf8");
  const submitted = seed
    .split("prisma.application.upsert(")
    .slice(1)
    .map((block) => block.slice(0, block.indexOf("\n  });")))
    .filter((block) => block.includes('newStatus: "Submitted"'));
  expect(submitted.length).toBeGreaterThan(10);
  for (const block of submitted) {
    const domains = block.slice(block.indexOf("domainApplications:"));
    expect(domains.match(/submittedAt: ts/g)?.length, block.slice(0, 80)).toBe(domains.match(/domainId:/g)?.length);
  }
});
