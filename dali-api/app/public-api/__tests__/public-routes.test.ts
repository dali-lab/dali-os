import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP = path.resolve(__dirname, "../..");
const routes = readFileSync(path.join(APP, "routes.ts"), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "generated" || name === "__tests__" ? [] : sources(full);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}

const PUBLIC = [
  "projects",
  "projects/:id",
  "team",
  "offerings",
  "application-cycle",
  "media",
  "blogs",
  "blogs/:id",
  "partner-meeting-requests",
];

describe("public routes", () => {
  it("serves all nine under /api/v1/public from files that exist", () => {
    for (const p of PUBLIC) {
      const match = new RegExp(`route\\(\\s*"api/v1/public/${p}",\\s*"([^"]+)"`).exec(routes);
      expect(match, p).not.toBeNull();
      expect(existsSync(path.join(APP, match![1]!)), match![1]).toBe(true);
    }
  });

  it("no longer registers anything under api/public", () => {
    expect(routes).not.toMatch(/"api\/public\//);
  });

  it("keeps the developer API routes registered", () => {
    for (const p of ["api/v1/tools", "api/v1/tools/:name", "api/v1/events"]) expect(routes).toContain(`"${p}"`);
  });

  it("never reads the shared secret again", () => {
    const offenders = sources(APP).filter((f) => /SHOWCASE_API_SECRET|requireShowcaseSecret|x-showcase-secret/.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => path.relative(APP, f))).toEqual([]);
  });

  it("guards every public handler with requirePublicKey", () => {
    const dir = path.join(APP, "public-api", "routes");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "api.v1.public.partner-meeting-requests.ts");
    expect(files).toHaveLength(8);
    for (const f of files) expect(readFileSync(path.join(dir, f), "utf8"), f).toContain("await requirePublicKey(request)");
    expect(readFileSync(path.join(APP, "public-api", "lib", "public-meeting-request.server.ts"), "utf8")).toContain("await requirePublicKey(request)");
  });
});
