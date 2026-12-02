import { describe, it, expect } from "vitest";
import { resolveSigningVariables } from "../signing-variables";

describe("signing variables", () => {
  it("resolves provided inputs and defaults the rest to empty", () => {
    expect(
      resolveSigningVariables({ term: "26S", upcomingTerm: "26X", memberName: "Ada Lovelace" }),
    ).toEqual({
      term: "26S",
      upcomingTerm: "26X",
      today: "",
      memberName: "Ada Lovelace",
      supervisorName: "",
      menteeName: "",
      partnerName: "",
      orgName: "",
      legalEntityName: "",
      legalEntityAddress: "",
      fee: "",
      fundingType: "",
      projectTitle: "",
    });
  });
});
