import { describe, it, expect } from "vitest";
import {
  AREA_TONES,
  accentAreaKey,
  NAV_AREAS,
  areaForPath,
  areasFor,
  activeSubtabHref,
  hasSubnavRow,
  iconForHref,
  isAreaSubtabPath,
  isPinnedActive,
  pinnedNavItems,
  HOME_NAV_ITEM,
  owningSubtab,
  ROOMS_NAV_ITEM,
  shellPageIcon,
  visibleAreas,
  visibleSubtabs,
  type RoleFlags,
} from "~/lib/nav-areas";
import { ADMIN_SECTIONS } from "~/admin/adminNav";
import { Bell, Calendar, HardDrive, Library, HelpCircle, Home, Mail, Settings } from "lucide-react";

const projects = NAV_AREAS.find((a) => a.key === "projects")!;

describe("accentAreaKey", () => {
  it("follows the sidebar on every page, also those in no section, and leaves Home alone", () => {
    for (const path of ["/documents/d1", "/slides/s1", "/whiteboard/w1", "/forms/edit/f1", "/drive", "/settings/general", "/core"])
      expect(accentAreaKey(path, "core")).toBe("core");
    expect(accentAreaKey("/", "core")).toBeUndefined();
  });
});

describe("areaForPath", () => {
  it("resolves hubs, sub-tabs and detail routes", () => {
    expect(areaForPath("/projects")?.key).toBe("projects");
    expect(areaForPath("/projects/staffing")?.key).toBe("projects");
    expect(areaForPath("/projects/abc123")?.key).toBe("projects");
    expect(areaForPath("/core")?.key).toBe("core");
  });

  it("still resolves an area hub that carries a query string", () => {
    // A favorited hub is stored as `pathname + search` (the topbar star),
    // and in tab mode the sidebar matches the focused tab's url — which keeps
    // its query. Without trimming it, the hub matched no area and the sidebar
    // fell back to the last-visited area (Projects by default).
    expect(areaForPath("/education?term=25F")?.key).toBe("education");
    expect(areaForPath("/hiring?q=x")?.key).toBe("hiring");
    expect(areaForPath("/projects#top")?.key).toBe("projects");
  });

  it("returns undefined for paths outside every area", () => {
    expect(areaForPath("/calendar")).toBeUndefined();
    expect(areaForPath("/notifications?filter=open")).toBeUndefined();
  });
});

describe("activeSubtabHref", () => {
  it.each(["/education/certificate-templates", "/education/certificate-templates/t1", "/education/manage/new"])("lights Offerings on %s", (path) => {
    const education = NAV_AREAS.find((a) => a.key === "education")!;
    expect(activeSubtabHref(education, path)).toBe("/education/offerings");
  });

  it("highlights the sub-tab owning the path", () => {
    expect(activeSubtabHref(projects, "/projects")).toBe("/projects");
    expect(activeSubtabHref(projects, "/core/staffing")).toBe("/core/staffing");
  });

  it("keeps the highlight when the sub-tab url carries a filter query", () => {
    expect(activeSubtabHref(projects, "/core/staffing?term=25F")).toBe(
      "/core/staffing",
    );
    expect(activeSubtabHref(projects, "/projects?term=25F")).toBe("/projects");
  });

  it("leaves a record page unhighlighted — it is not the hub", () => {
    expect(activeSubtabHref(projects, "/projects/abc123")).toBeUndefined();
    expect(activeSubtabHref(projects, "/projects/abc123?tab=tasks")).toBeUndefined();
  });
});

describe("isAreaSubtabPath", () => {
  it("recognises a sub-tab landing page with or without a query", () => {
    expect(isAreaSubtabPath("/core/staffing")).toBe(true);
    expect(isAreaSubtabPath("/core/staffing?term=25F")).toBe(true);
  });

  it("excludes hubs and record pages", () => {
    expect(isAreaSubtabPath("/projects")).toBe(false);
    expect(isAreaSubtabPath("/projects/abc123")).toBe(false);
  });

  it("recognises sub-tabs from BOTH area sets, so favorites survive the flag flip", () => {
    expect(isAreaSubtabPath("/core/staffing")).toBe(true);
    expect(isAreaSubtabPath("/projects/staffing")).toBe(false);
    expect(isAreaSubtabPath("/members/groups")).toBe(true);
  });
});

// Regression: the history arrows and the layout's flush top padding
// both stand down when a page renders its own nav row. Layout used to decide
// that from `handle.areaPills` alone, which broke both ways — calendar
// (areaSubnav) got a standalone arrow bar stacked on top of its own subnav
// row, and under the sidebar redesign areaPills pages hid the bar for a pill
// row no longer rendered.
describe("hasSubnavRow", () => {
  const m = (handle: unknown) => [{ handle }];

  it("is true for areaSubnav routes", () => {
    expect(hasSubnavRow(m({ areaSubnav: true }))).toBe(true);
  });

  it("is false for a plain route, and tolerates handle-less matches", () => {
    expect(hasSubnavRow(m({}))).toBe(false);
    expect(hasSubnavRow([{}, { handle: undefined }])).toBe(false);
  });

  it("takes the signal from any match in the chain, not just the leaf", () => {
    expect(hasSubnavRow([{ handle: {} }, { handle: { areaSubnav: true } }])).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* the role-grouped area set (nav-regroup flag retired — always on)    */
/* ------------------------------------------------------------------ */

const NOBODY: RoleFlags = {
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInterviewer: false,
  canViewForms: false,
  canViewStaffing: false,
  hasHiringAccess: false,
  hasActiveHiringAccess: false,
  isLabMentor: false,
  isInstructor: false,
  hasAlumniView: false,
};
const CORE: RoleFlags = { ...NOBODY, isCore: true, canViewForms: true, canViewStaffing: true };

// nav-regroup was retired — the role-grouped set is the only nav, and areasFor
// ignores flags. An empty map documents that at the call sites.
const REGROUP = {};
const COMMUNITY = {};

describe("area sets", () => {
  it("collapses to six areas", () => {
    expect(areasFor(REGROUP).map((a) => a.key)).toEqual([
      "projects",
      "community",
      "education",
      "core",
      "hiring",
      "admin",
    ]);
  });

  it("returns the role-grouped set with no args at all", () => {
    expect(areasFor().map((a) => a.key)).toEqual([
      "projects",
      "community",
      "education",
      "core",
      "hiring",
      "admin",
    ]);
  });

  it("shows a regular member only Lab, Community and Education", () => {
    expect(visibleAreas(NOBODY, REGROUP).map((a) => a.key)).toEqual([
      "projects",
      "community",
      "education",
    ]);
  });

  it("gives Core every area", () => {
    expect(visibleAreas(CORE, REGROUP).map((a) => a.key)).toEqual([
      "projects",
      "community",
      "education",
      "core",
      "admin",
    ]);
  });

  it("shows Hiring to a member on a live cycle, and not to one who is off it", () => {
    const onCycle = { ...NOBODY, hasActiveHiringAccess: true };
    expect(visibleAreas(onCycle, REGROUP).map((a) => a.key)).toContain("hiring");
    // hasHiringAccess (any cycle, ever) must NOT open the regrouped tab.
    const pastReviewer = { ...NOBODY, hasHiringAccess: true };
    expect(visibleAreas(pastReviewer, REGROUP).map((a) => a.key)).not.toContain("hiring");
  });
});

describe("Core area", () => {
  const core = () => areasFor(REGROUP).find((a) => a.key === "core")!;

  it("owns the process pages moved out of Projects and Admin", () => {
    const hrefs = core().subtabs.map((t) => t.href);
    expect(hrefs).toEqual(
      expect.arrayContaining([
        "/core/staffing",
        "/core/term-forms",
        "/core/agreements",
        "/core/communications",
      ]),
    );
    expect(hrefs.slice(0, 2)).toEqual(["/core", "/core/milestones"]);
  });

  it("no longer owns Attendance — it moved to the lab-wide surface under General", () => {
    expect(core().subtabs.map((t) => t.href)).not.toContain("/core/attendance");
    const general = areasFor(REGROUP).find((a) => a.key === "projects")!;
    expect(general.subtabs.map((t) => t.href)).toContain("/attendance");
  });

  it("hides Mentorship and Attendance from alumni, including alumni who still hold a mentor or Core role", () => {
    const lab = areasFor(REGROUP).find((a) => a.key === "projects")!;
    const hrefs = (r: RoleFlags) => visibleSubtabs(lab, r).map((t) => t.href);
    expect(hrefs({ ...NOBODY, isLabMentor: true })).toEqual(
      expect.arrayContaining(["/mentorship", "/attendance"]),
    );
    const alum = hrefs({ ...CORE, isLabMentor: true, hasAlumniView: true });
    expect(alum).not.toContain("/mentorship");
    expect(alum).not.toContain("/attendance");
    expect(alum).toEqual(expect.arrayContaining(["/projects", "/members"]));
    expect(alum).not.toContain("/community");
  });

  it("never offers Forms as a Core sub-tab — forms live in the Drive", () => {
    const core = areasFor(REGROUP).find((a) => a.key === "core")!;
    expect(visibleSubtabs(core, CORE).map((t) => t.href)).not.toContain("/forms");
  });
});

describe("Admin area", () => {
  it("lists the Overview and one sub-tab per admin section, in order", () => {
    const admin = areasFor(REGROUP).find((a) => a.key === "admin")!;
    expect(admin.subtabs.map((t) => t.label)).toEqual([
      "Overview",
      "Hire setup",
      "Reconcile",
      "Accounts",
      "Messaging",
      "Insights",
      "Platform",
      "Infrastructure",
      "Rooms",
      "Onboarding",
    ]);
  });

  it("hides the payroll pages from Core members who aren't admins", () => {
    const admin = areasFor(REGROUP).find((a) => a.key === "admin")!;
    expect(visibleSubtabs(admin, CORE).map((t) => t.label)).not.toEqual(expect.arrayContaining(["Reconcile"]));
    expect(visibleSubtabs(admin, { ...CORE, isAdmin: true }).map((t) => t.label)).toEqual(expect.arrayContaining(["Hire setup", "Reconcile"]));
  });

  it("carries the attention counts on Messaging, Platform and Infrastructure only", () => {
    const admin = areasFor(REGROUP).find((a) => a.key === "admin")!;
    const alerts = Object.fromEntries(admin.subtabs.map((t) => [t.label, t.alert]));
    expect(alerts).toMatchObject({ Messaging: "messaging", Platform: "platform", Infrastructure: "infrastructure" });
    expect(admin.subtabs.filter((t) => t.alert).map((t) => t.label)).toEqual(["Messaging", "Platform", "Infrastructure"]);
  });

  it("shows Infrastructure right after Platform", () => {
    const labels = areasFor(REGROUP).find((a) => a.key === "admin")!.subtabs.map((t) => t.label);
    expect(labels.indexOf("Infrastructure")).toBe(labels.indexOf("Platform") + 1);
  });

  it("lights the section's sub-tab on every tab page inside it", () => {
    const admin = areasFor(REGROUP).find((a) => a.key === "admin")!;
    expect(activeSubtabHref(admin, "/admin")).toBe("/admin");
    expect(activeSubtabHref(admin, "/admin/messaging/outbox")).toBe("/admin/messaging");
    expect(activeSubtabHref(admin, "/admin/payroll/reconcile")).toBe("/admin/payroll/reconcile");
    expect(activeSubtabHref(admin, "/admin/onboarding/abc")).toBe("/admin/onboarding");
  });
});

describe("admin section allocation", () => {
  it("is strictly system-level: no People & Access or Communications sections", () => {
    const keys = ADMIN_SECTIONS.map((c) => c.key);
    expect(keys).not.toContain("people");
    expect(keys).not.toContain("communications");
  });

  it("files the email transport (outbox, senders) under Messaging", () => {
    const messaging = ADMIN_SECTIONS.find((c) => c.key === "messaging")!;
    expect(messaging.sections.map((s) => s.key)).toEqual(["outbox", "senders"]);
  });
});

describe("areaForPath", () => {
  it("routes /core paths to Core and /projects paths to Projects", () => {
    expect(areaForPath("/core/staffing", REGROUP)?.key).toBe("core");
    expect(areaForPath("/core/access", REGROUP)?.key).toBe("core");
    // Agreements now lives at its own /core URL (its permanent console hub).
    expect(areaForPath("/core/agreements", REGROUP)?.key).toBe("core");
    expect(areaForPath("/core/agreements/abc123", REGROUP)?.key).toBe("core");
    expect(areaForPath("/admin/messaging/senders", REGROUP)?.key).toBe("admin");
    expect(areaForPath("/admin/rooms", REGROUP)?.key).toBe("admin");
    expect(areaForPath("/projects/42", REGROUP)?.key).toBe("projects");
  });

  // The email editor's URL and its only nav entry have to agree, or clicking
  // Core ▸ Communications ▸ Email swaps the sidebar to Admin and highlights
  // nothing. Editing copy is process, so Core owns the address; the transport
  // (senders, outbox) stays in Admin.
  it("keeps the email editor in Core and the email transport in Admin", () => {
    const core = areasFor(REGROUP).find((a) => a.key === "core")!;
    expect(areaForPath("/core/communications/email", REGROUP)?.key).toBe("core");
    expect(activeSubtabHref(core, "/core/communications/email")).toBe(
      "/core/communications",
    );
    expect(areaForPath("/core/communications/email?key=hiring:decision:Rejected", REGROUP)?.key)
      .toBe("core");
    expect(areaForPath("/admin/messaging/senders", REGROUP)?.key).toBe("admin");
    expect(areaForPath("/admin/messaging/outbox", REGROUP)?.key).toBe("admin");
  });

  // Every sidebar entry must point at a path its own area owns — the invariant
  // that a subtab linking out of its area (the retired `matchPrefix` escape
  // hatch) quietly broke.
  it("points every sub-tab at a path its own area claims", () => {
    for (const area of areasFor(REGROUP)) {
      for (const tab of area.subtabs) {
        if (tab.href.includes("?")) continue; // query-scoped deep links have their own rule
        expect(areaForPath(tab.href, REGROUP)?.key, `${area.key} ▸ ${tab.label}`).toBe(
          area.key,
        );
      }
    }
  });

  it("keeps Groups inside People, so the sidebar has one row for both", () => {
    const lab = areasFor(REGROUP).find((a) => a.key === "projects")!;
    expect(lab.subtabs.map((t) => t.label)).not.toContain("Groups");
    expect(areaForPath("/members/groups", REGROUP)?.key).toBe("projects");
    expect(activeSubtabHref(lab, "/members/groups")).toBe("/members");
  });

  it("keeps borrowed sub-tabs inside Projects", () => {
    // /members and /mentorship are Projects sub-tabs but sit outside its
    // hubPath, so prefix matching alone would strand them.
    expect(areaForPath("/members", REGROUP)?.key).toBe("projects");
    expect(areaForPath("/members/abc", REGROUP)?.key).toBe("projects");
    expect(areaForPath("/mentorship/browse", REGROUP)?.key).toBe("projects");
  });

  it("Partner CRM is a Core sub-tab, not a Projects one", () => {
    expect(areaForPath("/core/partners", REGROUP)?.key).toBe("core");
    expect(areaForPath("/core/partners/directory", REGROUP)?.key).toBe("core");
    expect(areaForPath("/core/partners/orgs/abc", REGROUP)?.key).toBe("core");
  });

  it("still resolves pre-regroup URLs to an area (they redirect at the route layer)", () => {
    // These addresses now 302 to their canonical /core (or /admin) path, but the
    // matcher must still place them so the redirecting hop highlights an area.
    expect(areaForPath("/projects/staffing")?.key).toBe("projects");
    expect(areaForPath("/admin/people")?.key).toBe("admin");
    expect(areaForPath("/admin/email-senders")?.key).toBe("admin");
  });

  it("ignores the query string", () => {
    expect(areaForPath("/core/staffing?term=25F", REGROUP)?.key).toBe("core");
  });

  it("leaves plain Drive urls unowned once regrouped (the pin, not an area, wins)", () => {
    // Drive is a pinned item after the regroup with no area to fall back on, so a
    // Drive url — filtered or not — belongs to no area. (Agreements used to claim
    // /drive?type=agreement via the query-scope rule; it now has its own /core
    // console instead, so that filtered url is back to the plain Drive.)
    expect(areaForPath("/drive", REGROUP)).toBeUndefined();
    expect(areaForPath("/drive?type=file", REGROUP)).toBeUndefined();
    expect(areaForPath("/drive?type=agreement", REGROUP)).toBeUndefined();
    expect(areaForPath("/drive/abc123", REGROUP)).toBeUndefined();
  });

  it("leaves Drive urls unowned behind the community flag too", () => {
    expect(areaForPath("/drive", COMMUNITY)).toBeUndefined();
    expect(areaForPath("/drive/abc123", COMMUNITY)).toBeUndefined();
  });

  it("owns and highlights the Agreements console at its plain /core URL", () => {
    const core = areasFor(REGROUP).find((a) => a.key === "core")!;
    expect(areaForPath("/core/agreements", REGROUP)?.key).toBe("core");
    expect(activeSubtabHref(core, "/core/agreements")).toBe("/core/agreements");
    expect(activeSubtabHref(core, "/core/agreements/abc123")).toBe("/core/agreements");
  });
});

describe("isPinnedActive", () => {
  it("lights the Drive pin on plain Drive urls, including filters and subtrees", () => {
    expect(isPinnedActive("/drive", "/drive", REGROUP)).toBe(true);
    expect(isPinnedActive("/drive?type=file", "/drive", REGROUP)).toBe(true);
    expect(isPinnedActive("/drive?scope=core", "/drive", REGROUP)).toBe(true);
    expect(isPinnedActive("/drive/abc123", "/drive", REGROUP)).toBe(true);
  });

  it("lights the Drive pin on filtered Drive urls (no Core deep-link claims them now)", () => {
    // Agreements no longer deep-links into the Drive, so a filtered Drive url is
    // owned by the pin again, not a Core sub-tab.
    expect(isPinnedActive("/drive?type=agreement", "/drive", REGROUP)).toBe(true);
    expect(isPinnedActive("/drive?type=emailTemplate", "/drive", REGROUP)).toBe(true);
  });

  it("is false for unrelated paths", () => {
    expect(isPinnedActive("/projects", "/drive", REGROUP)).toBe(false);
    expect(isPinnedActive("/core/staffing", "/drive", REGROUP)).toBe(false);
  });

  it("keeps the Drive pin lit on anything opened from Drive, but not on a form being filled in", () => {
    for (const path of ["/documents/d1", "/documents/file/f1", "/slides/s1", "/whiteboard/w1", "/forms/edit/f1?tab=summary"]) {
      expect(isPinnedActive(path, "/drive"), path).toBe(true);
      expect(shellPageIcon(path, "/"), path).toBe(HardDrive);
    }
    expect(isPinnedActive("/forms/fill/tok", "/drive")).toBe(false);
    expect(isPinnedActive("/documents/d1", "/resources")).toBe(false);
  });

  it("keeps the Drive pin lit behind the community flag", () => {
    expect(isPinnedActive("/drive", "/drive", COMMUNITY)).toBe(true);
    expect(isPinnedActive("/stories", "/drive", COMMUNITY)).toBe(false);
  });
});

describe("Community area", () => {
  const community = () => areasFor(COMMUNITY).find((a) => a.key === "community")!;
  const lab = (flags = {}) => areasFor(flags).find((a) => a.key === "projects")!;

  it("sits after Lab for every member", () => {
    expect(visibleAreas(NOBODY, COMMUNITY).map((a) => a.key)).toEqual([
      "projects",
      "community",
      "education",
    ]);
  });

  it("owns its four pages, with Connect as its hub and Stories at /stories", () => {
    expect(community().hubPath).toBe("/community");
    expect(visibleSubtabs(community(), NOBODY).map((t) => t.href)).toEqual([
      "/community",
      "/community/opportunities",
      "/community/gallery",
      "/stories",
    ]);
    expect(community().subtabs.find((t) => t.href === "/stories")?.label).toBe("Stories");
  });

  it("adds Pixel lab for current members only while the pixel-lab-members flag is on", () => {
    const on = areasFor({ ...COMMUNITY, "pixel-lab-members": true }).find((a) => a.key === "community")!;
    expect(visibleSubtabs(on, NOBODY).map((t) => [t.label, t.href]).at(-1)).toEqual(["Pixel lab", "/alumni/lab"]);
    expect(visibleSubtabs(on, { ...NOBODY, hasAlumniView: true }).map((t) => t.href)).not.toContain("/alumni/lab");
    expect(areaForPath("/alumni/lab", { ...COMMUNITY, "pixel-lab-members": true })?.key).toBe("community");
    expect(community().subtabs.map((t) => t.href)).not.toContain("/alumni/lab");
  });

  it("keeps the alumni map out of Lab", () => {
    expect(lab(COMMUNITY).subtabs.map((t) => t.href)).not.toContain("/community");
    expect(areaForPath("/community", COMMUNITY)?.key).toBe("community");
  });

  it("owns and highlights its pages, including the story pages under Stories", () => {
    expect(areaForPath("/community/gallery", COMMUNITY)?.key).toBe("community");
    expect(areaForPath("/stories", COMMUNITY)?.key).toBe("community");
    expect(areaForPath("/stories/abc", COMMUNITY)?.key).toBe("community");
    expect(activeSubtabHref(community(), "/stories/abc")).toBe("/stories");
  });

  it("points every sub-tab at a path the area claims", () => {
    for (const area of areasFor(COMMUNITY)) {
      for (const tab of area.subtabs) {
        expect(areaForPath(tab.href, COMMUNITY)?.key, `${area.key} ▸ ${tab.label}`).toBe(area.key);
      }
    }
  });

  it("recognises its sub-tabs as pinnable", () => {
    expect(isAreaSubtabPath("/community/opportunities")).toBe(true);
    expect(isAreaSubtabPath("/stories")).toBe(true);
  });
});

describe("Refer a partner", () => {
  const ALUM: RoleFlags = { ...NOBODY, hasAlumniView: true };
  const labHrefs = (r: RoleFlags) =>
    visibleSubtabs(visibleAreas(r, {}).find((a) => a.key === "projects")!, r).map((t) => t.href);

  it("keeps Refer a partner out of the alumni sidebar and files it under Opportunities", () => {
    expect(labHrefs(ALUM)).not.toContain("/refer");
    expect(areaForPath("/refer", {}, ALUM)?.key).toBe("projects");
    expect(activeSubtabHref(areaForPath("/refer", {}, ALUM)!, "/refer")).toBe("/community/opportunities");
  });
});

describe("alumni nav", () => {
  const ALUM: RoleFlags = { ...NOBODY, hasAlumniView: true };

  it("gives alumni Lab as their only area, with or without the community flag", () => {
    for (const flags of [REGROUP, COMMUNITY]) {
      expect(visibleAreas(ALUM, flags).map((a) => a.key)).toEqual(["projects"]);
    }
  });

  it("gives alumni Currently at DALI, Community and Opportunities", () => {
    const lab = visibleAreas(ALUM, COMMUNITY)[0];
    expect(visibleSubtabs(lab, ALUM).map((t) => t.href)).toEqual([
      "/currently",
      "/alumni/lab",
      "/community",
      "/community/opportunities",
    ]);
  });

  it("keeps Projects, Stories and the Gallery off the alumni sidebar; they open from the Currently page", () => {
    const lab = visibleAreas(ALUM, COMMUNITY)[0];
    const hrefs = visibleSubtabs(lab, ALUM).map((t) => t.href);
    for (const href of ["/projects", "/community/gallery", "/stories"]) {
      expect(hrefs).not.toContain(href);
    }
  });

  it("files Currently at DALI and Opportunities under Lab for alumni", () => {
    expect(areaForPath("/currently", COMMUNITY, ALUM)?.key).toBe("projects");
    expect(areaForPath("/community/opportunities", COMMUNITY, ALUM)?.key).toBe("projects");
    expect(areaForPath("/community/opportunities", COMMUNITY, NOBODY)?.key).toBe("community");
    for (const flags of [REGROUP, COMMUNITY]) expect(areaForPath("/community", flags, ALUM)?.key).toBe("projects");
  });

  it("files member profiles under Community for alumni, and the directory nowhere", () => {
    for (const flags of [REGROUP, COMMUNITY]) {
      const lab = areaForPath("/members/u1", flags, ALUM);
      expect(lab?.key).toBe("projects");
      expect(activeSubtabHref(lab!, "/members/u1")).toBe("/community");
      expect(areaForPath("/members", flags, ALUM)).toBeUndefined();
      expect(owningSubtab("/members/u1", flags, ALUM)?.href).toBe("/community");
      expect(owningSubtab("/members/u1", flags, NOBODY)).toBeUndefined();
    }
    expect(activeSubtabHref(areaForPath("/members/u1", COMMUNITY, NOBODY)!, "/members/u1")).toBe("/members");
  });

  it("lights Currently at DALI on the projects, stories and gallery it links to", () => {
    for (const flags of [REGROUP, COMMUNITY]) {
      for (const path of ["/projects", "/projects/p1", "/stories", "/stories/s1", "/stories/write/s1", "/community/gallery", "/community/gallery/g1", "/community/gallery/albums/a1"]) {
        const area = areaForPath(path, flags, ALUM);
        expect(area?.key).toBe("projects");
        expect(activeSubtabHref(area!, path)).toBe("/currently");
      }
    }
  });

  it("drops Currently at DALI for the one-page Home, keeping its pages in Lab with no row lit", () => {
    const flags = { ...COMMUNITY, "alumni-home": true };
    const lab = visibleAreas(ALUM, flags)[0];
    expect(visibleSubtabs(lab, ALUM).map((t) => t.href)).toEqual(["/alumni/lab", "/community", "/community/opportunities"]);
    for (const path of ["/projects", "/projects/p1", "/stories/s1", "/community/gallery", "/community/gallery/g1"]) {
      const area = areaForPath(path, flags, ALUM);
      expect(area?.key).toBe("projects");
      expect(activeSubtabHref(area!, path)).toBeUndefined();
    }
    expect(activeSubtabHref(lab, "/community")).toBe("/community");
    expect(areaForPath("/", flags, ALUM)).toBeUndefined();
    expect(visibleAreas(NOBODY, flags)).toEqual(visibleAreas(NOBODY, COMMUNITY));
  });

  it("keeps the gallery off Map for alumni and under Community for members", () => {
    const lab = areaForPath("/community/gallery/g1", COMMUNITY, ALUM)!;
    expect(activeSubtabHref(lab, "/community/gallery/g1")).not.toBe("/community");
    const community = areaForPath("/community/gallery/g1", COMMUNITY, NOBODY)!;
    expect(community.key).toBe("community");
    expect(activeSubtabHref(community, "/community/gallery/g1")).toBe("/community/gallery");
  });

  it("lights Map on a coffee chat for alumni", () => {
    const lab = areaForPath("/coffee-chats/c1", COMMUNITY, ALUM);
    expect(lab?.key).toBe("projects");
    expect(activeSubtabHref(lab!, "/coffee-chats/c1")).toBe("/community");
  });

  it("leaves members' projects and stories with their own areas", () => {
    expect(areaForPath("/projects/p1", COMMUNITY, NOBODY)?.key).toBe("projects");
    expect(activeSubtabHref(areaForPath("/projects/p1", COMMUNITY, NOBODY)!, "/projects/p1")).not.toBe("/currently");
    expect(areaForPath("/stories/s1", COMMUNITY, NOBODY)?.key).toBe("community");
  });

  it("still lights Opportunities, not Map, on the opportunities page", () => {
    const lab = areaForPath("/community/opportunities", COMMUNITY, ALUM)!;
    expect(activeSubtabHref(lab, "/community/opportunities")).toBe("/community/opportunities");
  });

  it("hides Education from alumni only", () => {
    expect(visibleAreas(ALUM).map((a) => a.key)).not.toContain("education");
    expect(visibleAreas(NOBODY).map((a) => a.key)).toContain("education");
    expect(visibleAreas({ ...CORE, hasAlumniView: true }).map((a) => a.key)).toEqual(["projects"]);
  });

  it("pins nothing for alumni, so they have no Drive", () => {
    expect(pinnedNavItems(ALUM)).toEqual([]);
    expect(pinnedNavItems(NOBODY).map((i) => i.href)).toEqual(["/drive", "/resources"]);
  });

  it("keeps Home at / for everyone", () => {
    expect(HOME_NAV_ITEM).toMatchObject({ label: "Home", href: "/" });
  });
});

describe("pinnedNavItems", () => {
  it("pins Drive, which no area carries", () => {
    expect(pinnedNavItems().map((i) => i.href)).toContain("/drive");
    for (const flags of [REGROUP, COMMUNITY]) {
      expect(areasFor(flags).flatMap((a) => a.subtabs.map((t) => t.href))).not.toContain("/drive");
    }
  });

  it("pins Resources at /resources after Drive with no flag, apart from Stories in Community", () => {
    const pinned = pinnedNavItems(NOBODY);
    expect(pinned.map((i) => [i.label, i.href])).toEqual([
      ["Drive", "/drive"],
      ["Resources", "/resources"],
    ]);
    expect(areaForPath("/resources", COMMUNITY)?.key).not.toBe("community");
    expect(areaForPath("/stories", COMMUNITY)?.key).toBe("community");
  });

  it("makes Rooms a tab of Calendar, not the pinned rail", () => {
    expect(pinnedNavItems().map((i) => i.href)).not.toContain("/rooms");
    expect(ROOMS_NAV_ITEM.href).toBe("/calendar/rooms");
    const areas = areasFor();
    expect(areas.find((a) => a.key === "projects")!.subtabs.map((t) => t.href)).not.toContain("/rooms");
    expect(areas.find((a) => a.key === "core")!.subtabs.map((t) => t.href)).not.toContain("/core/rooms");
    expect(areas.find((a) => a.key === "admin")!.subtabs.map((t) => t.href)).toContain("/admin/rooms");
  });
});

/* ------------------------------------------------------------------ */
/* Onboarding journeys: pinned for first-term members, Education otherwise */
/* ------------------------------------------------------------------ */

describe("onboarding placement", () => {
  const NEW: RoleFlags = { ...NOBODY, isNewMember: true };
  const areaHrefs = (key: string, r: RoleFlags, flags: object = {}) =>
    visibleSubtabs(visibleAreas(r, flags).find((a) => a.key === key)!, r).map((t) => t.href);
  const eduHrefs = (r: RoleFlags, flags: object = {}) => areaHrefs("education", r, flags);

  it("pins Journeys under Drive for a first-term member", () => {
    expect(pinnedNavItems(NEW).map((i) => i.label)).toEqual(["Drive", "Resources", "Journeys"]);
    expect(eduHrefs(NEW)).not.toContain("/journeys");
  });

  it("lights the pin, not the Education area, on a first-term member's journey pages", () => {
    expect(areaForPath("/journeys/fullstack/j1", {}, NEW)).toBeUndefined();
    expect(isPinnedActive("/journeys/fullstack/j1", "/journeys", {}, NEW)).toBe(true);
  });

  it("puts Journeys in the Education area for everyone else", () => {
    expect(pinnedNavItems(NOBODY).map((i) => i.href)).toEqual(["/drive", "/resources"]);
    expect(eduHrefs(NOBODY)).toContain("/journeys");
    expect(areaHrefs("projects", NOBODY)).not.toContain("/journeys");
    expect(areaForPath("/journeys/fullstack/j1", {}, NOBODY)?.key).toBe("education");
  });

  it("works with the Community flag too", () => {
    expect(eduHrefs(NOBODY, COMMUNITY)).toContain("/journeys");
    expect(areaHrefs("projects", NOBODY, COMMUNITY)).not.toContain("/community");
  });

  it("leaves alumni without it", () => {
    const ALUM: RoleFlags = { ...NOBODY, hasAlumniView: true };
    expect(pinnedNavItems(ALUM)).toEqual([]);
    expect(visibleAreas(ALUM).flatMap((a) => a.subtabs.map((t) => t.href))).not.toContain("/journeys");
  });
});

describe("area tones and descriptions", () => {
  const all = areasFor();

  it("gives every area a tone and a description", () => {
    for (const a of all) {
      expect(AREA_TONES[a.key], a.key).toBeDefined();
      expect(a.description, a.key).toBeTruthy();
    }
  });

  it("keeps descriptions free of em dashes", () => {
    for (const a of all) expect(a.description).not.toContain("\u2014");
  });
});

describe("shellPageIcon", () => {
  it.each([
    ["/", Home],
    ["/notifications", Bell],
    ["/calendar", Calendar],
    ["/calendar/meeting/abc", Calendar],
    ["/email?folder=inbox", Mail],
    ["/drive", HardDrive],
    ["/drive/folder/abc?scope=lab", HardDrive],
    ["/resources/abc", Library],
    ["/settings/notifications", Settings],
    ["/help", HelpCircle],
  ])("gives %s its sidebar glyph", (path, icon) => {
    expect(shellPageIcon(path, "/")).toBe(icon);
  });

  it("matches Home only on the exact home path", () => {
    expect(shellPageIcon("/community", "/community")).toBe(Home);
    expect(shellPageIcon("/projects", "/")).toBeUndefined();
  });

  it("does not match a path that only shares a prefix", () => {
    expect(shellPageIcon("/drivers", "/")).toBeUndefined();
    expect(shellPageIcon("/emails", "/")).toBeUndefined();
  });
});

describe("Core taskboard", () => {
  const coreHrefs = (flags: object) =>
    visibleSubtabs(visibleAreas(CORE, flags).find((a) => a.key === "core")!, CORE).map((t) => t.href);

  it("puts Taskboard first in the Core area", () => {
    expect(coreHrefs({})[0]).toBe("/core");
  });

  it("puts Milestones right after Taskboard", () => {
    expect(coreHrefs({}).slice(0, 2)).toEqual(["/core", "/core/milestones"]);
  });

  it("resolves the Milestones path and icon without flag context, for favorites", () => {
    expect(isAreaSubtabPath("/core/milestones")).toBe(true);
    expect(iconForHref("/core/milestones")).not.toBeNull();
  });
});

describe("alumni pixel lab", () => {
  const ALUM: RoleFlags = { ...NOBODY, hasAlumniView: true };
  const GAME = {};

  it("shows the pixel lab under Lab for alumni", () => {
    const lab = visibleAreas(ALUM, GAME)[0];
    expect(visibleSubtabs(lab, ALUM).map((t) => t.href)).toContain("/alumni/lab");
  });

  it("hides the pixel lab from members", () => {
    const memberHrefs = visibleAreas(NOBODY, GAME).flatMap((a) =>
      visibleSubtabs(a, NOBODY).map((t) => t.href),
    );
    expect(memberHrefs).not.toContain("/alumni/lab");
  });

  it("files the game pages under Lab for alumni, including the avatar creator", () => {
    expect(areaForPath("/alumni/lab", GAME, ALUM)?.key).toBe("projects");
    expect(areaForPath("/alumni/welcome", GAME, ALUM)?.key).toBe("projects");
    expect(activeSubtabHref(areaForPath("/alumni/welcome", GAME, ALUM)!, "/alumni/welcome")).toBe(
      "/alumni/lab",
    );
    expect(areaForPath("/alumni/lab", GAME, NOBODY)).toBeUndefined();
  });
});

describe("LayoutOS nav flags", () => {
  it("passes every flag the nav reads to the sidebar", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
    const navSource = read("../nav-areas.ts");
    const layoutSource = read("../../components/LayoutOS.tsx");
    const navFlags = layoutSource.slice(layoutSource.indexOf("const navFlags = {"));
    const navFlagBlock = navFlags.slice(0, navFlags.indexOf("}"));
    const readByNav = new Set([...navSource.matchAll(/flags(?:\.([a-z]+)|\["([a-z-]+)"\])/g)].map((m) => m[1] ?? m[2]));
    expect(readByNav.size).toBeGreaterThan(0);
    for (const key of readByNav) expect(navFlagBlock, key).toContain(`useFeatureFlag('${key}')`);
  });
});

describe("Paperwork", () => {
  const ALUM: RoleFlags = { ...NOBODY, hasAlumniView: true };
  const lab = (r: RoleFlags) => visibleAreas(r, {}).find((a) => a.key === "projects")!;
  const labHrefs = (r: RoleFlags) => visibleSubtabs(lab(r), r).map((t) => t.href);

  it("is in Lab for members and Core, with no separate Expenses or Refer a partner items", () => {
    for (const r of [NOBODY, CORE]) {
      const hrefs = labHrefs(r);
      expect(hrefs).toContain("/paperwork");
      expect(hrefs).not.toContain("/expenses");
      expect(hrefs).not.toContain("/refer");
    }
  });

  it("lights up on the expenses and referral pages", () => {
    for (const path of ["/expenses", "/refer", "/refer/new"]) {
      expect(areaForPath(path, {}, NOBODY)?.key).toBe("projects");
      expect(activeSubtabHref(lab(NOBODY), path)).toBe("/paperwork");
    }
    expect(activeSubtabHref(lab(NOBODY), "/paperwork")).toBe("/paperwork");
  });

  it("gives alumni no Paperwork and files referrals under Opportunities", () => {
    const hrefs = labHrefs(ALUM);
    expect(hrefs).not.toContain("/refer");
    expect(activeSubtabHref(lab(ALUM), "/refer")).toBe("/community/opportunities");
    expect(hrefs).not.toContain("/paperwork");
  });
});

describe("alumni tab", () => {
  const coreArea = (flags: Parameters<typeof areasFor>[0]) => areasFor(flags).find((a) => a.key === "core")!;
  const hrefs = (flags: Parameters<typeof areasFor>[0], roles: RoleFlags) =>
    visibleSubtabs(coreArea(flags), roles).map((t) => t.href);

  it("sits right after Expense review for Core", () => {
    const all = hrefs({}, CORE);
    expect(all[all.indexOf("/core/expenses") + 1]).toBe("/core/alumni");
  });

  it("is labelled Alumni", () => {
    expect(coreArea({}).subtabs.find((t) => t.href === "/core/alumni")?.label).toBe("Alumni");
  });

  it("never shows in the Core area to a member who is not Core", () => {
    expect(visibleAreas(NOBODY, {}).map((a) => a.key)).not.toContain("core");
  });

  it("lights up on its own path", () => {
    expect(areaForPath("/core/alumni", {})?.key).toBe("core");
  });
});

describe("education taskboard tab", () => {
  const tabsFor = (flags: Parameters<typeof areasFor>[0], roles: RoleFlags) =>
    visibleSubtabs(areasFor(flags).find((a) => a.key === "education")!, roles).map((t) => t.href);

  it("shows for Core and instructors with no flag involved", () => {
    expect(tabsFor({}, CORE)).toContain("/education/taskboard");
    expect(tabsFor({}, { ...NOBODY, isInstructor: true })).toContain("/education/taskboard");
  });

  it("stays hidden from other members", () => {
    expect(tabsFor({}, NOBODY)).not.toContain("/education/taskboard");
  });

  it("puts Taskboard first, ahead of the Hub and the other education tabs", () => {
    expect(tabsFor({}, CORE)).toEqual([
      "/education/taskboard",
      "/education",
      "/education/offerings",
      "/journeys",
      "/education/teaching",
      "/education/compliance",
    ]);
  });

  it("uses the same icon as the Core taskboard", () => {
    const edu = areasFor({}).find((a) => a.key === "education")!;
    const board = edu.subtabs.find((t) => t.href === "/education/taskboard");
    expect(board?.icon).toBe(iconForHref("/core"));
  });
});

describe("Expense review", () => {
  const coreHrefs = (flags: object) =>
    visibleSubtabs(visibleAreas(CORE, flags).find((a) => a.key === "core")!, CORE).map((t) => t.href);

  it("sits after Agreements in Core", () => {
    const hrefs = coreHrefs({});
    expect(hrefs.indexOf("/core/expenses")).toBe(hrefs.indexOf("/core/agreements") + 1);
  });

  it("lights up in Core, not under Paperwork", () => {
    expect(areaForPath("/core/expenses", {}, CORE)?.key).toBe("core");
    expect(activeSubtabHref(visibleAreas(CORE, {}).find((a) => a.key === "core")!, "/core/expenses?tab=cards")).toBe("/core/expenses");
  });
});

describe("pages reached from another page's tab or link", () => {
  const area = (key: string) => visibleAreas(CORE, {}).find((a) => a.key === key)!;

  it("lights Education's Hub on CE credit, which has no row of its own", () => {
    expect(visibleSubtabs(area("education"), { ...CORE, owesCeCredit: true }).map((t) => t.href)).not.toContain("/education/ce-credit");
    expect(activeSubtabHref(area("education"), "/education/ce-credit")).toBe("/education");
  });

  it("lights Mentorship on Warnings", () => {
    expect(areaForPath("/mentorship/warnings", {}, CORE)?.key).toBe("projects");
    expect(activeSubtabHref(area("projects"), "/mentorship/warnings")).toBe("/mentorship");
  });

  it("lists Hiring settings last in Hiring, for Core only", () => {
    const hiring = areasFor({}).find((a) => a.key === "hiring")!;
    expect(visibleSubtabs(hiring, CORE).at(-1)?.href).toBe("/hiring/settings");
    expect(visibleSubtabs(hiring, NOBODY).map((t) => t.href)).not.toContain("/hiring/settings");
  });
});
