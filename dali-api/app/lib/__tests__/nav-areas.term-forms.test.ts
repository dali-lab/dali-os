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

const ON = { "core-term-forms": true };
const core = (flags: Parameters<typeof areasFor>[0]) => areasFor(flags).find((a) => a.key === "core")!;
const hrefs = (flags: Parameters<typeof areasFor>[0]) => visibleSubtabs(core(flags), CORE).map((t) => t.href);

describe("Core nav with core-term-forms", () => {
  it("lists Term forms and Agreements, then Core settings last", () => {
    expect(hrefs({ ...ON, expenses: true })).toEqual([
      "/core",
      "/core/milestones",
      "/core/staffing",
      "/core/partners",
      "/core/term-forms",
      "/core/agreements",
      "/core/expenses",
      "/core/communications",
      "/core/settings",
    ]);
  });

  it("drops the three form pages, Roles & domains and Drive folders", () => {
    const list = hrefs(ON);
    for (const gone of ["/core/intent-to-work", "/core/project-bids", "/core/level-up", "/core/access", "/core/drive-folders"]) {
      expect(list).not.toContain(gone);
    }
  });

  it("keeps Alumni when its flag is on", () => {
    expect(hrefs({ ...ON, "alumni-outreach": true })).toContain("/core/alumni");
  });

  it("with the flag off keeps today's list, without Term forms or Core settings", () => {
    const list = hrefs({});
    expect(list).toEqual(
      expect.arrayContaining(["/core/intent-to-work", "/core/project-bids", "/core/level-up", "/core/access", "/core/agreements", "/core/drive-folders"]),
    );
    expect(list).not.toContain("/core/term-forms");
    expect(list).not.toContain("/core/settings");
  });

  it("keeps Agreements in both lists", () => {
    expect(hrefs({})).toContain(CORE_AGREEMENTS_HREF);
    expect(hrefs(ON)).toContain(CORE_AGREEMENTS_HREF);
  });

  it("keys the badges on hrefs that are in the flag-on list", () => {
    expect(hrefs(ON)).toEqual(expect.arrayContaining([CORE_TERM_FORMS_HREF, CORE_AGREEMENTS_HREF]));
  });

  it("gives every sub-tab label across areas once", () => {
    const labels = areasFor({ ...ON, expenses: true, paperwork: true }).flatMap((a) =>
      a.subtabs.filter((t) => a.key === "core" || ["Term forms", "Core settings", "Paperwork"].includes(t.label)).map((t) => t.label),
    );
    for (const label of ["Term forms", "Core settings", "Paperwork"]) {
      expect(labels.filter((l) => l === label)).toHaveLength(1);
    }
  });

  it("lights Term forms for its form pages and Core settings for the pages it moved", () => {
    const area = core(ON);
    expect(areaForPath("/core/term-forms/level-up?term=t1", ON)?.key).toBe("core");
    expect(activeSubtabHref(area, "/core/term-forms/level-up")).toBe("/core/term-forms");
    expect(activeSubtabHref(area, "/core/access")).toBe("/core/settings");
    expect(activeSubtabHref(area, "/core/drive-folders")).toBe("/core/settings");
  });
});
