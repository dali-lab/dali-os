import { describe, it, expect } from "vitest";
import { withNext } from "~/lib/login-next";
import {
  WALL_FILL_ORDER,
  WALL_SIZE,
  FAMILY_MOTIF,
  PIXEL_LAB_ITEM,
  buildInviteHistory,
  projectsLine,
  roleFamily,
  termStripLayout,
  tileById,
  worthALookItems,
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
  withoutStudentAddresses,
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

  it("keeps a query the path already has", () => {
    expect(withNext("/alumni/lab?board=u2", "/a?b=1")).toBe("/alumni/lab?board=u2&next=%2Fa%3Fb%3D1");
  });
});

describe("tileById", () => {
  it("finds a wall tile and falls back to a drawn one for an unknown id", () => {
    expect(tileById("t4").id).toBe("t4");
    expect(["solid", "loose"]).not.toContain(tileById("nope").motif);
  });
});

describe("roleFamily", () => {
  it("maps role names to the motif families", () => {
    expect(roleFamily("Fullstack Dev")).toBe("development");
    expect(roleFamily("Engineering")).toBe("development");
    expect(roleFamily("Design")).toBe("design");
    expect(roleFamily("UI/UX")).toBe("design");
    expect(roleFamily("Product")).toBe("product");
    expect(roleFamily("Legacy")).toBe("other");
    expect(FAMILY_MOTIF).toEqual({ development: "dot", design: "flower", product: "ring", core: "quarter", other: "half" });
  });
});

const term = (code: string, sortKey: number) => ({ id: code, code, sortKey });

describe("buildInviteHistory", () => {
  it("makes one term per term with a role, even with two projects, and counts distinct projects", () => {
    const history = buildInviteHistory({
      classYear: 2022,
      assignments: [
        { project: { id: "a", name: "Alpha" }, term: term("20W", 201), domain: { id: "d1", displayName: "Design" } },
        { project: { id: "b", name: "Beta" }, term: term("20W", 201), domain: { id: "d1", displayName: "Design" } },
        { project: { id: "a", name: "Alpha" }, term: term("20S", 202), domain: { id: "d2", displayName: "Engineering" } },
      ],
      core: [],
    });
    expect(history.terms.map((t) => [t.code, t.family, t.projects])).toEqual([
      ["20W", "design", ["Alpha", "Beta"]],
      ["20S", "development", ["Alpha"]],
    ]);
    expect(history.projectCount).toBe(2);
    expect(history.projectNames).toEqual(["Alpha", "Beta"]);
  });

  it("uses the quarter circle for a Core-only term and the half circle for a legacy role", () => {
    const history = buildInviteHistory({
      classYear: null,
      assignments: [{ project: { id: "a", name: "Alpha" }, term: term("19F", 194), domain: { id: "domain_legacy", displayName: "Legacy" } }],
      core: [{ term: term("20W", 201) }],
    });
    expect(history.terms.map((t) => [t.code, t.family, t.role])).toEqual([
      ["19F", "other", ""],
      ["20W", "core", "Core"],
    ]);
  });
});

describe("termStripLayout", () => {
  it("keeps 60px labeled tiles up to 7 terms", () => {
    expect(termStripLayout(1)).toEqual({ shown: 1, size: 60, labelAll: true });
    expect(termStripLayout(7)).toEqual({ shown: 7, size: 60, labelAll: true });
  });

  it("shrinks 8 to 12 terms into one row down to 35px and labels only the ends", () => {
    const eight = termStripLayout(8);
    const twelve = termStripLayout(12);
    expect(eight.labelAll).toBe(false);
    expect(eight.size).toBeLessThan(60);
    expect(eight.size).toBeGreaterThan(twelve.size);
    expect(twelve).toEqual({ shown: 12, size: 35, labelAll: false });
  });

  it("shows only the latest 12 past 12 terms", () => {
    expect(termStripLayout(14)).toEqual({ shown: 12, size: 35, labelAll: false });
  });
});

describe("projectsLine", () => {
  it("names up to four projects, then says how many more", () => {
    expect(projectsLine(["A"])).toBe("A");
    expect(projectsLine(["A", "B", "C"])).toBe("A, B and C");
    expect(projectsLine(["A", "B", "C", "D"])).toBe("A, B, C and D");
    expect(projectsLine(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C, D and 2 more");
  });
});

describe("worthALookItems", () => {
  it("lists opportunities, nearby alumni and similar alumni, with the pixel lab kept apart", () => {
    const items = worthALookItems({ connect: { title: "Alumni in Boston", detail: "3 nearby on Map" }, peers: { detail: "x" } });
    expect(items.map((i) => i.title)).toEqual(["Opportunities", "Alumni in Boston", "Similar alumni"]);
    expect(items.map((i) => i.to)).toEqual(["/community/opportunities", "/community", "/community"]);
    expect(PIXEL_LAB_ITEM.to).toBe("/alumni/welcome");
  });

  it("sends Similar alumni to the Map filtered to the named project", () => {
    const items = worthALookItems({ connect: { title: "x", detail: "x" }, peers: { detail: "x", to: "/community?project=p1" } });
    expect(items[2].to).toBe("/community?project=p1");
  });
});

describe("withoutStudentAddresses", () => {
  const options = [
    { address: "ada@gmail.com", proven: true, current: true },
    { address: "ada@example.com", proven: true, current: false },
    { address: "ada.lovelace.22@dartmouth.edu", proven: true, current: false },
  ];

  it("drops student addresses and keeps a non-student preselection", () => {
    const r = withoutStudentAddresses({ options, preselected: "ada@example.com" });
    expect(r.options.map((o) => o.address)).toEqual(["ada@gmail.com", "ada@example.com"]);
    expect(r.preselected).toBe("ada@example.com");
  });

  it("falls back to the current address when the preselection is a student address", () => {
    expect(withoutStudentAddresses({ options, preselected: "ada.lovelace.22@dartmouth.edu" }).preselected).toBe("ada@gmail.com");
  });

  it("preselects nothing when the current address is the student one", () => {
    const r = withoutStudentAddresses({
      options: [
        { address: "ada@example.com", proven: false, current: false },
        { address: "ada.lovelace.22@dartmouth.edu", proven: true, current: true },
      ],
      preselected: "ada.lovelace.22@dartmouth.edu",
    });
    expect(r.preselected).toBeNull();
  });
});
