import { describe, it, expect } from "vitest";
import { resolveGeneralAccess, spaceDefaultAccess } from "../general-access";

describe("spaceDefaultAccess", () => {
  it("is lab-wide edit in the Lab and Restricted everywhere else, Core included", () => {
    expect(spaceDefaultAccess("Lab")).toEqual({ linkAccess: "LabMembers", linkPermission: "Edit" });
    for (const ws of ["Core", "Project", "EducationOffering", "Member", null, undefined]) {
      expect(spaceDefaultAccess(ws)).toEqual({ linkAccess: "Restricted", linkPermission: "View" });
    }
  });
});

describe("resolveGeneralAccess", () => {
  const explicit = (linkAccess: string, linkPermission = "View") => ({ linkAccess, linkPermission });
  const inherit = { linkAccess: "Inherit", linkPermission: "View" };

  it("uses the item's own explicit value, including Restricted", () => {
    expect(resolveGeneralAccess([explicit("Restricted"), explicit("LabMembers", "Edit")], "Lab")).toEqual({
      linkAccess: "Restricted",
      linkPermission: "View",
      index: 0,
    });
  });

  it("takes the access and the permission of the nearest explicit ancestor", () => {
    expect(resolveGeneralAccess([inherit, inherit, explicit("LabMembers", "Comment"), explicit("Public")], "Project")).toEqual({
      linkAccess: "LabMembers",
      linkPermission: "Comment",
      index: 2,
    });
  });

  it("falls back to the space default, marked index -1", () => {
    expect(resolveGeneralAccess([inherit, inherit], "Lab")).toEqual({ linkAccess: "LabMembers", linkPermission: "Edit", index: -1 });
    expect(resolveGeneralAccess([inherit], "Project")).toEqual({ linkAccess: "Restricted", linkPermission: "View", index: -1 });
    expect(resolveGeneralAccess([], "Lab").index).toBe(-1);
  });

  it("treats a missing value as an explicit Restricted", () => {
    expect(resolveGeneralAccess([{ linkAccess: null }, explicit("Public")], "Lab")).toMatchObject({ linkAccess: "Restricted", index: 0 });
  });
});
