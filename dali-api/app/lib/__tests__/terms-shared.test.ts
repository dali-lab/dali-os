import { describe, expect, it } from "vitest";
import { ALL_TERMS, UPCOMING, cycleChoices, cycleLabel, termChoices, type TermOption } from "~/lib/terms.shared";

const TERMS: TermOption[] = [
  { id: "t-25s", code: "25S" },
  { id: "t-25f", code: "25F", isCurrent: true },
  { id: "t-26w", code: "26W" },
  { id: "t-25x", code: "25X" },
];

describe("termChoices", () => {
  it("lists All terms, then newest first, whatever order the terms came in", () => {
    expect(termChoices(TERMS).map((o) => o.label)).toEqual(["All terms", "26W", "25F (current)", "25X", "25S"]);
    expect(termChoices(TERMS)[0].value).toBe(ALL_TERMS);
  });

  it("gives each row its code, its full name and which one is current", () => {
    expect(termChoices(TERMS, { includeAll: false }).slice(0, 2)).toEqual([
      { value: "t-26w", label: "26W", code: "26W", detail: "Winter 2026" },
      { value: "t-25f", label: "25F (current)", code: "25F", detail: "Fall 2025", hint: "Current" },
    ]);
  });

  it("shows a term's own hint when it isn't current", () => {
    expect(termChoices([{ id: "a", code: "26W", hint: "Not open" }], { includeAll: false })[0].hint).toBe("Not open");
  });

  it("spells terms out for people outside the lab", () => {
    expect(termChoices(TERMS, { includeAll: false, fullNames: true }).slice(0, 2)).toEqual([
      { value: "t-26w", label: "Winter 2026" },
      { value: "t-25f", label: "Fall 2025", hint: "Current" },
    ]);
  });

  it("handles an empty term list", () => {
    expect(termChoices([])).toEqual([{ value: ALL_TERMS, label: "All terms" }]);
  });

  it("puts Current & upcoming ahead of All terms when opted in", () => {
    expect(termChoices(TERMS, { includeUpcoming: true }).slice(0, 2).map((o) => o.value)).toEqual([UPCOMING, ALL_TERMS]);
  });
});

describe("cycleLabel", () => {
  it("shortens a cycle named after its term and leaves other names alone", () => {
    expect(cycleLabel("Fall 2026")).toBe("26F");
    expect(cycleLabel("Summer 2027")).toBe("27X");
    expect(cycleLabel("Fellowship 2026")).toBe("Fellowship 2026");
  });
});

describe("cycleChoices", () => {
  it("puts All cycles first", () => {
    const rows = cycleChoices([{ id: ALL_TERMS, name: "All cycles" }, { id: "c2", name: "Core 2026" }, { id: "c1", name: "Fall 2026" }]);
    expect(rows.map((r) => r.value)).toEqual([ALL_TERMS, "c1", "c2"]);
  });

  it("lists newest first with the code, the name and a hint, then cycles with their own names", () => {
    expect(
      cycleChoices([{ id: "c2", name: "Core 2026" }, { id: "c1", name: "Fall 2026", hint: "Open" }, { id: "c3", name: "Winter 2027" }]),
    ).toEqual([
      { value: "c3", label: "27W", code: "27W", detail: "Winter 2027" },
      { value: "c1", label: "26F", code: "26F", detail: "Fall 2026", hint: "Open" },
      { value: "c2", label: "Core 2026" },
    ]);
  });
});
