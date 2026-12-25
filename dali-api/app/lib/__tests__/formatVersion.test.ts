import { describe, expect, it } from "vitest";
import { formatVersionMeta } from "~/lib/formatVersion";

describe("formatVersionMeta", () => {
  it("writes the date like every list, in Eastern time", () => {
    expect(
      formatVersionMeta({
        name: "Challenge",
        createdAt: "2024-10-02T02:00:00Z",
        createdBy: { firstName: "Sophie", lastName: "Park" },
      }),
    ).toBe("Oct 1, 2024 · Sophie P.");
  });
  it("says nothing when neither the date nor the author is known", () => {
    expect(formatVersionMeta({ name: "Challenge", createdAt: "not a date" })).toBeNull();
  });
});
