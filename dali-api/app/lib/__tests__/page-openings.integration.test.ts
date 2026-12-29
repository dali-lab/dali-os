import { describe, expect, it } from "vitest";
import { indexPageBody, readPageOpenings } from "~/lib/doc-search.server";
import { makePage, makeUser } from "~/lib/__tests__/integration-fixtures.docs";

describe("readPageOpenings", () => {
  it("cuts each asked-for page's text and leaves out pages with none stored", async () => {
    const { id: userId } = await makeUser("Ada", "L");
    const [asked, unindexed, other] = await Promise.all(["Asked", "Unindexed", "Other"].map((title) => makePage(userId, { title })));
    await indexPageBody(asked.id, "Goals\nShip the map", new Date());
    await indexPageBody(other.id, "Not asked for", new Date());
    expect(await readPageOpenings([asked.id, unindexed.id], 10)).toEqual(new Map([[asked.id, "Goals\nShip"]]));
  });

  it("returns nothing for no pages", async () => {
    expect(await readPageOpenings([], 10)).toEqual(new Map());
  });
});
