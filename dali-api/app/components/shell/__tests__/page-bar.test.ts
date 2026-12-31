import { describe, expect, it } from "vitest";
import { fallbackPageLabel, pageBarCrumbs } from "~/components/shell/page-bar-model";
import { resolvePageBarTrail } from "~/components/Breadcrumbs";
import { itemTrail, noteTrail } from "~/components/notebooks/note-trail";
import { starLabels } from "~/components/shell/PageBar";

const labels = (crumbs: { label: string }[]) => crumbs.map((c) => c.label);

describe("pageBarCrumbs", () => {
  it("files the gallery and stories under Lab, not Map, on the one-page alumni home", () => {
    const viewer = { flags: { "alumni-home": true }, roles: { hasAlumniView: true, isNewMember: false } };
    for (const [path, title] of [["/community/gallery", "Gallery"], ["/stories", "Stories"], ["/projects", "Projects"]]) {
      const crumbs = pageBarCrumbs({ path, trail: [{ label: title }], title, ...viewer });
      expect(crumbs).toEqual([{ label: "Lab", to: "/projects" }, { label: title, to: undefined }]);
    }
  });

  it("leads with the area the page belongs to", () => {
    expect(
      labels(
        pageBarCrumbs({
          path: "/projects/abc",
          trail: [{ label: "Projects", to: "/projects" }, { label: "DALI OS" }],
          title: "DALI OS",
        }),
      ),
    ).toEqual(["Lab", "Projects", "DALI OS"]);
  });

  it("links every crumb but the leaf", () => {
    const crumbs = pageBarCrumbs({
      path: "/projects/abc",
      trail: [{ label: "Projects", to: "/projects" }, { label: "DALI OS", to: "/projects/abc" }],
      title: "DALI OS",
    });
    expect(crumbs.map((c) => c.to)).toEqual(["/projects", "/projects", undefined]);
  });

  it("puts a sub-tab page under its area", () => {
    expect(labels(pageBarCrumbs({ path: "/projects", trail: [{ label: "Projects" }], title: "Projects" }))).toEqual([
      "Lab",
      "Projects",
    ]);
  });

  it("names a section page the way the rail does, not by its page title", () => {
    expect(labels(pageBarCrumbs({ path: "/members", trail: [], title: "Directory" }))).toEqual(["Lab", "People"]);
  });

  it("names a destination with no page title, instead of the app name", () => {
    expect(labels(pageBarCrumbs({ path: "/calendar", trail: [], title: "" }))).toEqual(["Calendar"]);
  });

  it("does not repeat the destination when the page is titled the same", () => {
    expect(labels(pageBarCrumbs({ path: "/email", trail: [], title: "Email" }))).toEqual(["Email"]);
  });

  it("files a document under Drive", () => {
    expect(labels(pageBarCrumbs({ path: "/documents/p1", trail: [{ label: "test" }], title: "test" }))).toEqual([
      "Drive",
      "test",
    ]);
  });

  it("follows a route's own trail home over the url prefix", () => {
    expect(
      labels(
        pageBarCrumbs({
          path: "/documents/file/f1",
          trail: [{ label: "Projects", to: "/projects" }, { label: "Hood AR", to: "/projects/h" }, { label: "spec.pdf" }],
          title: "spec.pdf",
        }),
      ),
    ).toEqual(["Lab", "Projects", "Hood AR", "spec.pdf"]);
  });

  it("shows Home on the home page", () => {
    expect(labels(pageBarCrumbs({ path: "/", trail: [], title: "" }))).toEqual(["Home"]);
  });

  it("shows just the title for a page outside any section", () => {
    expect(labels(pageBarCrumbs({ path: "/settings", trail: [], title: "Settings" }))).toEqual(["Settings"]);
  });

  it("shows nothing with no section, trail or title", () => {
    expect(pageBarCrumbs({ path: "/settings", trail: [], title: "" })).toEqual([]);
  });
});

describe("pageBarCrumbs for alumni", () => {
  const ALUM = { hasAlumniView: true, isNewMember: false };
  const ID = "clxyzabcdefghijklmnop";
  const leaf = (pathname: string, label: string) => [{ pathname, handle: { breadcrumb: () => label }, data: {} }];
  const crumbsAt = (path: string, matches: unknown[], title: string, roles?: typeof ALUM) =>
    pageBarCrumbs({
      path,
      trail: resolvePageBarTrail(matches as never, path, "")?.crumbs ?? [],
      title,
      flags: {},
      roles,
    }).map((c) => (c.to ? `${c.label} → ${c.to}` : c.label));

  it("shows Home only on /", () => {
    expect(crumbsAt("/", [], "", ALUM)).toEqual(["Home"]);
  });

  it("puts the map under Lab, like the rail", () => {
    expect(crumbsAt("/community", leaf("/community", "Map"), "Map", ALUM)).toEqual([
      "Lab → /currently",
      "Map",
    ]);
  });

  it("files the gallery under Lab, not under the Map that shares its /community prefix", () => {
    expect(crumbsAt("/community/gallery", leaf("/community/gallery", "Gallery"), "Gallery", ALUM)).toEqual([
      "Lab → /currently",
      "Gallery",
    ]);
    expect(
      crumbsAt(`/community/gallery/${ID}`, [...leaf("/community/gallery", "Gallery"), ...leaf(`/community/gallery/${ID}`, "Spring demo")], "Spring demo", ALUM),
    ).toEqual(["Lab → /currently", "Gallery → /community/gallery", "Spring demo"]);
    expect(crumbsAt("/community/opportunities", leaf("/community/opportunities", "Opportunities"), "Opportunities", ALUM)).toEqual([
      "Lab → /currently",
      "Opportunities",
    ]);
  });

  it("files a story under Lab, then Stories, by its title", () => {
    expect(crumbsAt(`/stories/${ID}`, leaf(`/stories/${ID}`, "Demo day"), "Demo day", ALUM)).toEqual([
      "Lab → /currently",
      "Stories → /stories",
      "Demo day",
    ]);
  });

  it("files a member's profile under Map", () => {
    expect(crumbsAt(`/members/${ID}`, leaf(`/members/${ID}`, "Ada Lovelace"), "Ada Lovelace", ALUM)).toEqual([
      "Lab → /currently",
      "Map → /community",
      "Ada Lovelace",
    ]);
  });

  it("keeps the member trails for everyone else", () => {
    expect(crumbsAt(`/members/${ID}`, leaf(`/members/${ID}`, "Ada Lovelace"), "Ada Lovelace")).toEqual([
      "Lab → /projects",
      "People → /members",
      "Ada Lovelace",
    ]);
    expect(crumbsAt("/community", leaf("/community", "Map"), "Map")).toEqual(["Community → /community", "Map"]);
    expect(
      crumbsAt(`/community/gallery/${ID}`, [...leaf("/community/gallery", "Gallery"), ...leaf(`/community/gallery/${ID}`, "Spring demo")], "Spring demo"),
    ).toEqual(["Community → /community", "Gallery → /community/gallery", "Spring demo"]);
    expect(crumbsAt(`/stories/${ID}`, leaf(`/stories/${ID}`, "Demo day"), "Demo day")).toEqual([
      "Community → /community",
      "Stories → /stories",
      "Demo day",
    ]);
  });

  it("never links a page with no index", () => {
    expect(crumbsAt(`/coffee-chats/${ID}`, leaf(`/coffee-chats/${ID}`, "Coffee chat with Ada"), "", ALUM)).toEqual([
      "Lab → /currently",
      "Map → /community",
      "Coffee chats",
      "Coffee chat with Ada",
    ]);
    expect(crumbsAt(`/stories/write/${ID}`, [], "Draft", ALUM)).toEqual([
      "Lab → /currently",
      "Stories → /stories",
      "Write",
      "Details",
    ]);
  });
});

describe("pageBarCrumbs under Paperwork", () => {
  const leaf = (pathname: string, label: string) => [{ pathname, handle: { breadcrumb: () => label }, data: {} }];
  const crumbsAt = (path: string, matches: unknown[], title: string) =>
    pageBarCrumbs({
      path,
      trail: resolvePageBarTrail(matches as never, path.split("?")[0], "")?.crumbs ?? [],
      title,
      flags: {},
    }).map((c) => (c.to ? `${c.label} → ${c.to}` : c.label));

  it("files Expenses under Paperwork, which claims it in the rail", () => {
    expect(crumbsAt("/expenses", leaf("/expenses", "Expenses"), "Expenses")).toEqual([
      "Lab → /projects",
      "Paperwork → /paperwork",
      "Expenses",
    ]);
    expect(crumbsAt("/expenses?expense=abc", leaf("/expenses", "Expenses"), "Expenses")).toEqual([
      "Lab → /projects",
      "Paperwork → /paperwork",
      "Expenses",
    ]);
  });

  it("files Refer a partner and its pages under Paperwork", () => {
    expect(crumbsAt("/refer", [], "Refer a partner")).toEqual([
      "Lab → /projects",
      "Paperwork → /paperwork",
      "Refer a partner",
    ]);
    expect(crumbsAt("/refer/new", [], "New referral")).toEqual([
      "Lab → /projects",
      "Paperwork → /paperwork",
      "Refer → /refer",
      "New",
    ]);
  });

  it("does not repeat Paperwork on its own page", () => {
    expect(crumbsAt("/paperwork", [], "Paperwork")).toEqual(["Lab → /projects", "Paperwork"]);
  });
});

describe("fallbackPageLabel", () => {
  it("names the destinations and home", () => {
    expect(fallbackPageLabel("/calendar?view=week")).toBe("Calendar");
    expect(fallbackPageLabel("/calendar/rooms")).toBe("Calendar");
    expect(fallbackPageLabel("/")).toBe("Home");
  });

  it("is empty elsewhere", () => {
    expect(fallbackPageLabel("/projects")).toBe("");
  });
});

describe("starLabels", () => {
  it("offers to add an unstarred page", () => {
    expect(starLabels({ favorited: false, inSidebar: false })).toEqual({
      tooltip: "Add this page to favorites",
      aria: "Add this page to favorites",
    });
  });

  it("offers to remove a starred page", () => {
    expect(starLabels({ favorited: true, inSidebar: false }).tooltip).toBe("Remove this page from favorites");
  });

  it("explains a page that already lives in the sidebar", () => {
    expect(starLabels({ favorited: false, inSidebar: true }).tooltip).toBe("Already in the sidebar");
  });
});

describe("a document's Drive path", () => {
  const location = {
    scopeId: "lab",
    scopeLabel: "General",
    folderId: "f2",
    folders: [
      { id: "f1", title: "Design" },
      { id: "f2", title: "Wayfinding" },
    ],
    path: "General › Design › Wayfinding",
  };

  it("lists the space by the name the Drive shows, then every folder, linking each into the Drive", () => {
    expect(itemTrail(location, "test")).toEqual([
      { label: "Lab", to: "/drive?scope=lab" },
      { label: "Design", to: "/drive?scope=lab&folder=f1" },
      { label: "Wayfinding", to: "/drive?scope=lab&folder=f2" },
      { label: "test" },
    ]);
  });

  it("shows the Drive's open space and folder, without repeating Drive", () => {
    const driveTrail = [{ label: "Drive", to: "/drive" }, ...itemTrail(location, "").slice(0, -1)];
    expect(labels(pageBarCrumbs({ path: "/drive?scope=lab&folder=f2", trail: driveTrail, title: "Drive" }))).toEqual([
      "Drive",
      "Lab",
      "Design",
      "Wayfinding",
    ]);
  });

  it("reads as Drive, then that path, in the page bar", () => {
    expect(
      labels(pageBarCrumbs({ path: "/documents/p1", trail: itemTrail(location, "test"), title: "test" })),
    ).toEqual(["Drive", "Lab", "Design", "Wayfinding", "test"]);
  });

  it("keeps a note's notebook in its trail", () => {
    expect(labels(noteTrail(location, { id: "nb", title: "Weekly sync" }, "Oct 22"))).toEqual([
      "Lab",
      "Design",
      "Wayfinding",
      "Weekly sync",
      "Oct 22",
    ]);
  });
});

describe("resolvePageBarTrail", () => {
  const docMatch = (data: unknown) => ({
    pathname: "/documents/p1",
    data,
    handle: {
      hideBreadcrumbs: true,
      shellTrail: (d: unknown) => (d as { trail: { label: string }[] | null }).trail,
    },
  });

  it("uses the route's shell trail when the route has no trail of its own", () => {
    const trail = resolvePageBarTrail(
      [docMatch({ trail: [{ label: "General", to: "/drive?scope=lab" }, { label: "test" }] })],
      "/documents/p1",
      "",
    );
    expect(labels(trail!.crumbs)).toEqual(["General", "test"]);
  });

  it("stays out of the way when the route has no shell trail", () => {
    expect(resolvePageBarTrail([docMatch({ trail: null })], "/documents/p1", "")).toBeNull();
  });

  it("prefers a trail the route builds itself", () => {
    const match = {
      pathname: "/documents/p1",
      data: {},
      handle: {
        breadcrumbTrail: () => [{ label: "Notebook", to: "/documents/nb" }, { label: "Tab" }],
        shellTrail: () => [{ label: "General", to: "/drive?scope=lab" }, { label: "Other" }],
      },
    };
    expect(labels(resolvePageBarTrail([match], "/documents/p1", "")!.crumbs)).toEqual(["Notebook", "Tab"]);
  });
});
