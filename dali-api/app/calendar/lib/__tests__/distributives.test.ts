import { describe, expect, it } from "vitest";
import { normalizeCulture, normalizeDistributive, requirementName } from "../distributives";

describe("normalizeDistributive", () => {
  it("drops the V prefix Dartmouth's API puts on distributive codes", () => {
    for (const code of ["ART", "LIT", "TMV", "INT", "SOC", "QDS", "SCI", "SLA", "TAS", "TLA"]) {
      expect(normalizeDistributive(`V${code}`)).toBe(code);
    }
  });

  it("spells out INT pairings the way the ORC prints them", () => {
    expect(normalizeDistributive("VITM")).toBe("INT or TMV");
    expect(normalizeDistributive("VISC")).toBe("INT or SCI");
    expect(normalizeDistributive("VISO")).toBe("INT or SOC");
    expect(normalizeDistributive("VILI")).toBe("INT or LIT");
    expect(normalizeDistributive("VIAR")).toBe("INT or ART");
    expect(normalizeDistributive("VITL")).toBe("INT or TLA");
    expect(normalizeDistributive("VIQD")).toBe("INT or QDS");
  });

  it("hides the W attributes the catalog never shows", () => {
    for (const code of ["WHCA", "WHCP", "WII", "WSSI", "WANS", "WQFR", "WNAL"]) {
      expect(normalizeDistributive(code)).toBeNull();
    }
  });

  it("passes an unknown code through as sent", () => {
    expect(normalizeDistributive("VXYZ")).toBe("VXYZ");
    expect(normalizeDistributive("")).toBeNull();
  });
});

describe("normalizeCulture", () => {
  it("drops the V prefix on world culture codes", () => {
    expect(normalizeCulture("VW")).toBe("W");
    expect(normalizeCulture("VNW")).toBe("NW");
    expect(normalizeCulture("VCI")).toBe("CI");
  });
});

describe("requirementName", () => {
  it("names distributives, world culture and INT pairings", () => {
    expect(requirementName("SOC")).toBe("Social analysis");
    expect(requirementName("NW")).toBe("World culture: Non-Western cultures");
    expect(requirementName("INT or TMV")).toBe(
      "Counts as international or comparative studies, or systems and traditions of thought, meaning and value",
    );
    expect(requirementName("VXYZ")).toBeNull();
  });
});
