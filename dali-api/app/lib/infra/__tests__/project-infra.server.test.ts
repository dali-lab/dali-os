import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    project: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    infraFlyOrgToken: { findMany: vi.fn(), findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("../crypto.server", () => ({
  decryptSecret: (s: string) => `plain:${s}`,
  encryptSecret: (s: string) => `enc:${s}`,
}));

import {
  buildInfraConfigUpdate,
  getFlyWriteTokenForOrg,
  getProjectInfraCreds,
  infraConfigFromForm,
  listEnabledInfraProjectCreds,
  listInfraProjects,
} from "../project-infra.server";

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([]);
});

describe("buildInfraConfigUpdate neonProjectIds", () => {
  it("leaves linked databases unchanged when not submitted", () => {
    expect(buildInfraConfigUpdate({ neonOrgId: "org-dali-1" })).not.toHaveProperty("neonProjectIds");
  });

  it("saves the submitted databases", () => {
    expect(buildInfraConfigUpdate({ neonProjectIds: ["np-a", "np-b"] }).neonProjectIds).toEqual(["np-a", "np-b"]);
  });

  it("clears links when an empty list is submitted", () => {
    expect(buildInfraConfigUpdate({ neonProjectIds: [] }).neonProjectIds).toEqual([]);
  });

  it("trims, drops blanks, and dedupes", () => {
    expect(buildInfraConfigUpdate({ neonProjectIds: [" np-a ", "", "np-a", "np-b"] }).neonProjectIds).toEqual([
      "np-a",
      "np-b",
    ]);
  });
});

describe("buildInfraConfigUpdate flyAppNames", () => {
  it("leaves linked apps unchanged when not submitted", () => {
    expect(buildInfraConfigUpdate({ flyOrgSlug: "dali-os" })).not.toHaveProperty("flyAppNames");
  });

  it("trims, drops blanks, and dedupes", () => {
    expect(buildInfraConfigUpdate({ flyAppNames: [" web ", "", "web", "worker"] }).flyAppNames).toEqual(["web", "worker"]);
  });

  it("clears an org set to blank", () => {
    expect(buildInfraConfigUpdate({ flyOrgSlug: "", neonOrgId: "" })).toEqual({ flyOrgSlug: null, neonOrgId: null });
  });
});

describe("infraConfigFromForm", () => {
  function form(entries: [string, string][]) {
    const f = new FormData();
    for (const [k, v] of entries) f.append(k, v);
    return f;
  }

  it("reads orgs, linked lists, and the sweep toggle", () => {
    expect(
      infraConfigFromForm(
        form([
          ["flyOrgSlug", " dali-os "],
          ["flyAppNames", "web"],
          ["flyAppNames", "worker"],
          ["neonOrgId", "org-dali-1"],
          ["neonProjectIds", "np-a"],
          ["flyWholeOrg", "on"],
          ["infraEnabled", "on"],
        ]),
      ),
    ).toEqual({
      flyOrgSlug: "dali-os",
      flyAppNames: ["web", "worker"],
      neonOrgId: "org-dali-1",
      neonProjectIds: ["np-a"],
      flyWholeOrg: true,
      infraEnabled: true,
      flyReadToken: undefined,
      flyWriteToken: undefined,
    });
  });

  it("treats missing checkboxes as off and empty lists as cleared", () => {
    const out = infraConfigFromForm(form([["flyOrgSlug", ""]]));
    expect(out.infraEnabled).toBe(false);
    expect(out.flyWholeOrg).toBe(false);
    expect(out.flyAppNames).toEqual([]);
    expect(out.neonProjectIds).toEqual([]);
  });

  it("passes typed tokens through for encryption", () => {
    const out = infraConfigFromForm(form([["flyReadToken", "FlyV1 r"], ["flyWriteToken", " "]]));
    expect(out.flyReadToken).toBe("FlyV1 r");
    expect(out.flyWriteToken).toBeUndefined();
  });
});

describe("buildInfraConfigUpdate flyWholeOrg", () => {
  it("saves the whole-org flag when submitted", () => {
    expect(buildInfraConfigUpdate({ flyWholeOrg: true }).flyWholeOrg).toBe(true);
    expect(buildInfraConfigUpdate({ flyWholeOrg: false }).flyWholeOrg).toBe(false);
  });

  it("leaves it unchanged when not submitted", () => {
    expect(buildInfraConfigUpdate({ flyOrgSlug: "ultrasound" })).not.toHaveProperty("flyWholeOrg");
  });
});

const configRow = {
  id: "p1",
  name: "Ultrasound",
  flyOrgSlug: "ultrasound" as string | null,
  flyAppNames: [],
  neonOrgId: null,
  neonProjectIds: [],
  flyReadTokenEnc: "own-r" as string | null,
  flyWriteTokenEnc: "own-w" as string | null,
  flyWholeOrg: true,
  infraEnabled: true,
};

describe("Fly token lookup", () => {
  it("prefers the org token over the project's own tokens", async () => {
    prismaMock.project.findUnique.mockResolvedValue(configRow);
    prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([{ orgSlug: "ultrasound", tokenEnc: "org" }]);
    const creds = await getProjectInfraCreds("p1");
    expect(creds).toMatchObject({ flyReadToken: "plain:org", flyWriteToken: "plain:org", flyWholeOrg: true });
    expect(prismaMock.infraFlyOrgToken.findMany.mock.calls[0][0].where).toEqual({ orgSlug: { in: ["ultrasound"] } });
  });

  it("falls back to the project's own tokens without an org token", async () => {
    prismaMock.project.findUnique.mockResolvedValue(configRow);
    const creds = await getProjectInfraCreds("p1");
    expect(creds).toMatchObject({ flyReadToken: "plain:own-r", flyWriteToken: "plain:own-w" });
  });

  it("skips the org token read for a project with no Fly org", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ ...configRow, flyOrgSlug: null, flyReadTokenEnc: null, flyWriteTokenEnc: null });
    expect(await getProjectInfraCreds("p1")).toMatchObject({ flyReadToken: null, flyWriteToken: null });
    expect(prismaMock.infraFlyOrgToken.findMany).not.toHaveBeenCalled();
  });

  it("never uses another org's token", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ ...configRow, flyReadTokenEnc: null, flyWriteTokenEnc: null });
    prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([{ orgSlug: "dali-os", tokenEnc: "other" }]);
    expect(await getProjectInfraCreds("p1")).toMatchObject({ flyReadToken: null, flyWriteToken: null });
  });

  it("reads org tokens once for the whole sweep set", async () => {
    prismaMock.project.findMany.mockResolvedValue([
      configRow,
      { ...configRow, id: "p2", flyOrgSlug: "dali-os", flyReadTokenEnc: null, flyWriteTokenEnc: null },
    ]);
    prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([{ orgSlug: "dali-os", tokenEnc: "os" }]);
    const creds = await listEnabledInfraProjectCreds();
    expect(creds.map((c) => c.flyReadToken)).toEqual(["plain:own-r", "plain:os"]);
    expect(prismaMock.infraFlyOrgToken.findMany).toHaveBeenCalledTimes(1);
  });
});

describe("getFlyWriteTokenForOrg", () => {
  it("returns the org token when there is one", async () => {
    prismaMock.infraFlyOrgToken.findUnique.mockResolvedValue({ tokenEnc: "org" });
    expect(await getFlyWriteTokenForOrg("ultrasound")).toBe("plain:org");
    expect(prismaMock.project.findFirst).not.toHaveBeenCalled();
  });

  it("falls back to a write token from a project in the org", async () => {
    prismaMock.infraFlyOrgToken.findUnique.mockResolvedValue(null);
    prismaMock.project.findFirst.mockResolvedValue({ flyWriteTokenEnc: "w" });
    expect(await getFlyWriteTokenForOrg("dali-os")).toBe("plain:w");
    expect(prismaMock.project.findFirst.mock.calls[0][0].where).toEqual({
      flyOrgSlug: "dali-os",
      flyWriteTokenEnc: { not: null },
    });
  });

  it("returns null when nothing in the org has a write token", async () => {
    prismaMock.infraFlyOrgToken.findUnique.mockResolvedValue(null);
    prismaMock.project.findFirst.mockResolvedValue(null);
    expect(await getFlyWriteTokenForOrg("new-org")).toBeNull();
  });
});

describe("listInfraProjects", () => {
  const row = {
    id: "p1",
    name: "Ultrasound",
    flyOrgSlug: null,
    flyAppNames: [],
    neonOrgId: null,
    neonProjectIds: [],
    flyReadTokenEnc: "secret",
    flyWriteTokenEnc: null,
    flyWholeOrg: false,
    infraEnabled: true,
  };

  it("lists configured projects by default", async () => {
    prismaMock.project.findMany.mockResolvedValue([row]);
    await listInfraProjects();
    expect(prismaMock.project.findMany.mock.calls[0][0].where).toHaveProperty("OR");
  });

  it("lists every project when asked for all", async () => {
    prismaMock.project.findMany.mockResolvedValue([]);
    await listInfraProjects({ all: true });
    expect(prismaMock.project.findMany.mock.calls[0][0].where).toBeUndefined();
  });

  it("scopes all to the term but keeps configured projects", async () => {
    prismaMock.project.findMany.mockResolvedValue([]);
    await listInfraProjects({ all: true, termId: "t26f" });
    const where = prismaMock.project.findMany.mock.calls[0][0].where;
    expect(where.OR[0]).toEqual({ projectTerms: { some: { termId: "t26f" } } });
    expect(where.OR[1]).toHaveProperty("OR");
  });

  it("reports token presence without the ciphertext", async () => {
    prismaMock.project.findMany.mockResolvedValue([row]);
    const [info] = await listInfraProjects();
    expect(info).toEqual({
      projectId: "p1",
      name: "Ultrasound",
      flyOrgSlug: null,
      flyAppNames: [],
      neonOrgId: null,
      neonProjectIds: [],
      flyWholeOrg: false,
      infraEnabled: true,
      hasFlyReadToken: true,
      hasFlyWriteToken: false,
      hasFlyOrgToken: false,
    });
  });

  it("counts an org token as both read and write access", async () => {
    prismaMock.project.findMany.mockResolvedValue([
      { ...row, flyOrgSlug: "ultrasound", flyReadTokenEnc: null },
    ]);
    prismaMock.infraFlyOrgToken.findMany.mockResolvedValue([{ orgSlug: "ultrasound", tokenEnc: "org" }]);
    const [info] = await listInfraProjects();
    expect(info).toMatchObject({ hasFlyReadToken: true, hasFlyWriteToken: true, hasFlyOrgToken: true });
    expect(JSON.stringify(info)).not.toContain("tokenEnc");
  });
});
