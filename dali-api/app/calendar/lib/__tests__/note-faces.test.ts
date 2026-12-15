import { describe, expect, it } from "vitest";
import { noteFacesOfUsers } from "~/calendar/lib/note-suggest-input";

describe("noteFacesOfUsers", () => {
  it("carries each member's photo into the face list", () => {
    expect(
      noteFacesOfUsers([
        { id: "a", firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", photoUrl: "https://img.test/a.jpg" },
        { id: "b", firstName: "Bo", lastName: "Diddley", daliEmail: null },
      ]),
    ).toEqual([
      { id: "a", name: "Ada Lovelace", photoUrl: "https://img.test/a.jpg" },
      { id: "b", name: "Bo Diddley", photoUrl: null },
    ]);
  });

  it("falls back to the address, then to Member, when a name is blank", () => {
    expect(
      noteFacesOfUsers([
        { id: "a", firstName: "", lastName: "", daliEmail: "ada@example.edu" },
        { id: "b", firstName: "", lastName: "", daliEmail: null },
      ]).map((f) => f.name),
    ).toEqual(["ada@example.edu", "Member"]);
  });
});
