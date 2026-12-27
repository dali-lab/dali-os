import { describe, expect, it } from "vitest";
import {
  CORE_AGREEMENTS_HREF,
  CORE_TERM_FORMS_HREF,
  activeSubtabHref,
  areaForPath,
  areasFor,
  visibleSubtabs,
  type RoleFlags,
} from "~/lib/nav-areas";

const CORE: RoleFlags = {
  isCore: true,
  isAdmin: false,
  isDomainLead: false,
  isInterviewer: false,
  canViewForms: true,
  canViewStaffing: true,
  hasHiringAccess: false,
  hasActiveHiringAccess: false,
  isLabMentor: false,
  isInstructor: false,
  hasAlumniView: false,
};

const core = () => areasFor().find((a) => a.key === "core")!;
const hrefs = () => visibleSubtabs(core(), CORE).map((t) => t.href);

describe("Core nav", () => {
  it("lists Term forms and Agreements, then Core settings last", () => {
    expect(hrefs()).toEqual([
      "/core",
      "/core/milestones",
      "/core/staffing",
      "/core/partners",
      "/core/term-forms",
      "/core/agreements",
      "/core/expenses",
      "/core/alumni",
      "/core/communications",
      "/core/settings",
    ]);
  });

  it("leaves out the three old form pages, Roles & domains and Drive folders", () => {
    const list = hrefs();
    for (const gone of ["/core/intent-to-work", "/core/project-bids", "/core/level-up", "/core/access", "/core/drive-folders"]) {
      expect(list).not.toContain(gone);
    }
  });

  it("keeps Alumni", () => {
    expect(hrefs()).toContain("/core/alumni");
  });

  it("keys the badges on hrefs that are in the list", () => {
    expect(hrefs()).toEqual(expect.arrayContaining([CORE_TERM_FORMS_HREF, CORE_AGREEMENTS_HREF]));
  });

  it("gives every sub-tab label across areas once", () => {
    const labels = areasFor().flatMap((a) =>
      a.subtabs.filter((t) => a.key === "core" || ["Term forms", "Core settings", "Paperwork"].includes(t.label)).map((t) => t.label),
    );
    for (const label of ["Term forms", "Core settings", "Paperwork"]) {
      expect(labels.filter((l) => l === label)).toHaveLength(1);
    }
  });

  it("lights Term forms for its form pages and Core settings for the pages it moved", () => {
    const area = core();
    expect(areaForPath("/core/term-forms/level-up?term=t1")?.key).toBe("core");
    expect(activeSubtabHref(area, "/core/term-forms/level-up")).toBe("/core/term-forms");
    expect(activeSubtabHref(area, "/core/access")).toBe("/core/settings");
    expect(activeSubtabHref(area, "/core/drive-folders")).toBe("/core/settings");
  });
});
