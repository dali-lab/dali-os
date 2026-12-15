import { describe, expect, it } from "vitest";
import { inheritedHint, spaceAccessNote, type AccessSourceRow } from "~/drive/lib/access-sources";

const row = (over: Partial<AccessSourceRow>): AccessSourceRow => ({
  key: "k",
  label: "Everyone in the lab",
  permission: "View",
  origin: "space",
  originText: "From the lab",
  ...over,
});

describe("spaceAccessNote", () => {
  it("says who sees the item because of its space and how to keep it from them", () => {
    const note = spaceAccessNote({
      rows: [row({ key: "project:bs", label: "Bike Share project team", count: 7 }), row({ key: "lab" })],
      spaceName: "the Bike Share space",
    });
    expect(note).toBe(
      "Bike Share project team and everyone in the lab can see this because it's in the Bike Share space. To keep it from them, move it to My Drive or to a folder with limited access.",
    );
  });

  it("names the lab for a lab doc", () => {
    expect(spaceAccessNote({ rows: [row({})], spaceName: "the lab" })).toContain("Everyone in the lab can see this because it's in the lab.");
  });

  it("has no note when nothing comes from the space", () => {
    expect(spaceAccessNote({ rows: [row({ origin: "folder" })], spaceName: null })).toBeNull();
    expect(spaceAccessNote({ rows: [], spaceName: null })).toBeNull();
  });
});

describe("inheritedHint", () => {
  it("points a folder row at the folder and a space row at the item's place", () => {
    expect(inheritedHint({ origin: "folder" })).toBe("Change it on the folder.");
    expect(inheritedHint({ origin: "space" })).toBe("Set by where it is. Move it to change it.");
  });
});
