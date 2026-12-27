import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const routes = resolve(__dirname, "../../../routes");
const source = (file: string) => readFileSync(resolve(routes, file), "utf8");

describe("onboarding landing wiring", () => {
  it.each([
    "auth.handoff.ts",
    "auth.pair.start.ts",
    "auth.pair.poll.ts",
    "auth.pair.approve.ts",
    "layout.tsx",
    "documents.$pageId.tsx",
  ])("%s never goes through the alumni landing check", (file) => {
    const text = source(file);
    expect(text).not.toContain("alumniLandingFor");
    expect(text).not.toContain("alumni-onboarding.server");
  });

  it.each(["login.tsx", "alumni.invite.$token.tsx"])("%s lands through the check", (file) => {
    expect(source(file)).toContain("alumniLandingFor");
  });
});
