import { describe, expect, it } from "vitest";
import { buildPartnerNav } from "../partner-nav";

const group = (orgId: string, orgName: string, projects: { id: string; name: string; iconEmoji: string | null }[]) => ({
  orgId,
  orgName,
  projects,
});

describe("buildPartnerNav", () => {
  it("is Home and Documents alone with no projects", () => {
    expect(buildPartnerNav([]).map((i) => [i.label, i.href])).toEqual([
      ["Home", "/partner"],
      ["Documents", "/partner/documents"],
    ]);
  });

  it("adds one row per project and carries the project emoji", () => {
    const nav = buildPartnerNav([
      group("o1", "Acme", [
        { id: "p1", name: "Atlas", iconEmoji: "🚀" },
        { id: "p2", name: "Beacon", iconEmoji: null },
      ]),
    ]);
    expect(nav.slice(2).map((i) => [i.label, i.href, i.emoji])).toEqual([
      ["Atlas", "/partner/projects/p1", "🚀"],
      ["Beacon", "/partner/projects/p2", null],
    ]);
  });

  it("prefixes the org name when the account spans several orgs", () => {
    const nav = buildPartnerNav([
      group("o1", "Acme", [{ id: "p1", name: "Atlas", iconEmoji: null }]),
      group("o2", "Beta", [{ id: "p2", name: "Atlas", iconEmoji: null }]),
    ]);
    expect(nav.slice(2).map((i) => i.label)).toEqual(["Acme · Atlas", "Beta · Atlas"]);
  });
});
