import { describe, it, expect } from "vitest";
import {
  WALL_FILL_ORDER,
  WALL_SIZE,
  blockById,
  blockIdFor,
  classTag,
  joinRoles,
  normalizeLinkedinUrl,
  parseDietary,
  joinDietary,
  workYearsLabel,
  titleCase,
  summarizeDali,
  onboardingExitPath,
  screenForStep,
  wallFilledForScreen,
  withNext,
  ONBOARDING_SCREENS,
} from "../alumni-onboarding";

describe("wall", () => {
  it("has 18 distinct blocks, none sharing a cell", () => {
    expect(WALL_FILL_ORDER).toHaveLength(WALL_SIZE);
    const cells = new Set(WALL_FILL_ORDER.map((t) => `${t.col},${t.row}`));
    expect(cells.size).toBe(WALL_SIZE);
  });

  it("places 0, 0, 6, 12, 15 and 18 blocks across the screens", () => {
    expect(ONBOARDING_SCREENS.map(wallFilledForScreen)).toEqual([0, 0, 6, 12, 15, 18]);
  });
});

describe("screenForStep", () => {
  it("maps saved steps to screens, with none and lab landing on the start screen", () => {
    expect([null, "lab", "email", "details", "about", "openTo"].map((s) => screenForStep(s as never))).toEqual([
      "start",
      "start",
      "email",
      "details",
      "about",
      "openTo",
    ]);
  });
});

describe("onboardingExitPath", () => {
  it("keeps a safe relative path and falls back to the home page otherwise", () => {
    expect(onboardingExitPath("/projects?x=1")).toBe("/projects?x=1");
    expect(onboardingExitPath(null)).toBe("/");
    expect(onboardingExitPath(undefined)).toBe("/");
    expect(onboardingExitPath("")).toBe("/");
    expect(onboardingExitPath("https://evil.example")).toBe("/");
    expect(onboardingExitPath("//evil.example")).toBe("/");
    expect(onboardingExitPath("/\\evil.example")).toBe("/");
    expect(onboardingExitPath("projects")).toBe("/");
  });
});

describe("withNext", () => {
  it("appends an encoded next only when there is one", () => {
    expect(withNext("/alumni/lab", "/a?b=1")).toBe("/alumni/lab?next=%2Fa%3Fb%3D1");
    expect(withNext("/alumni/lab", null)).toBe("/alumni/lab");
  });
});

describe("finished block", () => {
  it("is stable per user and never an empty or loose tile", () => {
    expect(blockIdFor("user-1")).toBe(blockIdFor("user-1"));
    for (const id of ["a", "b", "c", "d", "e", "f", "g"]) {
      const block = blockById(blockIdFor(id));
      expect(["solid", "loose"]).not.toContain(block.motif);
    }
  });
});

describe("summarizeDali", () => {
  const row = (project: string, term: string, sortKey: number, domain: string) => ({
    project: { id: project, name: project },
    term: { id: term, sortKey },
    domain: { displayName: domain },
  });

  it("counts distinct projects and terms and orders roles by term", () => {
    const s = summarizeDali([
      row("Hood", "t2", 2, "Design"),
      row("Habitat", "t1", 1, "Development"),
      row("Habitat", "t2", 2, "Design"),
    ]);
    expect(s).toEqual({
      projectCount: 2,
      termCount: 2,
      projectNames: ["Habitat", "Hood"],
      roles: ["Development", "Design"],
    });
    expect(joinRoles(s.roles)).toBe("Development, then Design");
  });

  it("leaves Legacy out of the roles but keeps the project and term counts", () => {
    const s = summarizeDali([
      { ...row("Habitat", "t1", 1, "Legacy"), domain: { id: "domain_legacy", displayName: "Legacy" } },
      { ...row("Hood", "t2", 2, "Design"), domain: { id: "d2", displayName: "Design" } },
    ]);
    expect(s).toEqual({ projectCount: 2, termCount: 2, projectNames: ["Habitat", "Hood"], roles: ["Design"] });
  });

  it("is empty for someone with no projects", () => {
    expect(summarizeDali([])).toEqual({ projectCount: 0, termCount: 0, projectNames: [], roles: [] });
  });
});

describe("normalizeLinkedinUrl", () => {
  it.each([
    ["linkedin.com/in/ada-lovelace", "https://www.linkedin.com/in/ada-lovelace/"],
    ["https://linkedin.com/in/ada-lovelace/?utm=1", "https://www.linkedin.com/in/ada-lovelace/"],
    ["https://www.linkedin.com/in/ada-lovelace", "https://www.linkedin.com/in/ada-lovelace/"],
    ["emmayu", "https://www.linkedin.com/in/emmayu/"],
    ["", ""],
  ])("normalizes %s", (raw, expected) => {
    expect(normalizeLinkedinUrl(raw)).toBe(expected);
  });

  it.each(["https://example.com/in/ada", "linkedin.com/company/dali", "https://linkedin.com/", "two words", "ab"])(
    "rejects %s",
    (raw) => {
      expect(normalizeLinkedinUrl(raw)).toBeNull();
    },
  );
});

describe("dietary chips", () => {
  it("splits a saved value into known chips and something else", () => {
    expect(parseDietary("Vegan, Gluten-free, no peanuts")).toEqual({ chips: ["Vegan", "Gluten-free"], other: "no peanuts" });
  });

  it("joins chips with commas and drops None", () => {
    expect(joinDietary(["Vegan", "None"], "no peanuts")).toBe("Vegan, no peanuts");
  });
});

describe("work years", () => {
  it("shows only now when there is no start or end", () => {
    expect(workYearsLabel({ startYear: null, endYear: null })).toBe("Now");
  });

  it("shows an end year alone as until", () => {
    expect(workYearsLabel({ startYear: null, endYear: 2023 })).toBe("Until 2023");
  });

  it("shows a range and a current job with a start", () => {
    expect(workYearsLabel({ startYear: 2021, endYear: 2023 })).toBe("2021 to 2023");
    expect(workYearsLabel({ startYear: 2023, endYear: null })).toBe("2023 to now");
  });
});

describe("titleCase", () => {
  it("capitalizes each word without lowering acronyms", () => {
    expect(titleCase("digital arts design")).toBe("Digital Arts Design");
    expect(titleCase("UX research")).toBe("UX Research");
  });
});

describe("helpers", () => {
  it("builds the name tag with a two digit class year", () => {
    expect(classTag("Ada Lovelace", 2024)).toBe("Ada Lovelace '24");
    expect(classTag("Ada Lovelace", null)).toBe("Ada Lovelace");
  });
});
