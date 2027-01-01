import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { user: { findMany: vi.fn(async () => []) } } }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectPartnerToPortal: vi.fn(async () => null),
}));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn(async () => ({ hasAlumniView: true })) }));
vi.mock("~/lib/shell-user.server", () => ({
  loadShellUser: vi.fn(async () => ({ timeZone: "America/New_York", birthday: null, alumniOnboardedAt: null, alumniOnboardingStep: null })),
}));
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({
  loadLabProgress: vi.fn(async () => ({ labAnswered: 5, labTotal: 18 })),
  savedOnboardingStep: (raw: string | null) => (raw === "lab" || raw === "about" ? raw : null),
}));
vi.mock("~/lib/tasks.server", () => ({ listMyProjectTasks: vi.fn(async () => []), listOpenTasks: vi.fn(async () => []) }));
vi.mock("~/lib/roles", () => ({ currentTermStrict: vi.fn(async () => null), getUserRoles: vi.fn(async () => ({ isLabMember: true })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => false) }));
vi.mock("~/community/lib/gallery.server", () => ({ loadGalleryHighlights: vi.fn(async () => [{ id: "g1" }]) }));
vi.mock("~/members/lib/home-updates.server", () => ({ loadHomeUpdates: vi.fn(async () => [{ id: "story:s1" }]) }));
vi.mock("~/components/CommandPalette", () => ({ resultIcon: vi.fn() }));
vi.mock("~/members/lib/home-timeline.server", () => ({
  loadHomeEvents: vi.fn(async () => [{ id: "e1" }]),
  loadTermProjects: vi.fn(async () => ({ count: 4, oldProject: null })),
  loadTermGap: vi.fn(async () => ({ next: "27W", nextStarts: "2027-01-04T00:00:00.000Z", last: "26F" })),
  loadProjectPeers: vi.fn(async () => []),
  loadOpenTo: vi.fn(async () => ({ coffeeChats: false, resumeReviews: true, mentoring: false, speaking: false })),
}));

import { requireAuth } from "~/lib/auth";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { currentTermStrict } from "~/lib/roles";
import { loadShellUser } from "~/lib/shell-user.server";
import { loadLabProgress } from "~/alumni/lib/alumni-onboarding.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadHomeEvents, loadProjectPeers } from "~/members/lib/home-timeline.server";
import { listMyProjectTasks } from "~/lib/tasks.server";
import { loader } from "../home";

beforeEach(() => {
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
});

describe("home loader", () => {
  it("starts the task and alumni reads without waiting for the viewer's row", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(listMyProjectTasks).mockClear();
    vi.mocked(readOnlyRoles).mockClear();
    vi.mocked(loadShellUser).mockImplementationOnce(async () => {
      await gate;
      return { timeZone: "America/New_York", birthday: null, alumniOnboardedAt: null, alumniOnboardingStep: null } as never;
    });
    const pending = loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    await new Promise((r) => setTimeout(r, 0));
    expect(listMyProjectTasks).toHaveBeenCalled();
    expect(readOnlyRoles).toHaveBeenCalled();
    release();
    expect(await pending).toMatchObject({ tz: "America/New_York" });
  });

  it("gives alumni the home page instead of sending them to Community", async () => {
    const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(res).not.toBeInstanceOf(Response);
    expect(res).toMatchObject({ tasks: [], birthdays: [], week: null });
  });

  it("shows alumni the Baker tower home", async () => {
    const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(res).toMatchObject({ alumniHome: true });
  });

  it("loads the coming-up timeline only for the alumni home", async () => {
    vi.mocked(currentTermStrict).mockResolvedValue({
      id: "t1",
      code: "26F",
      startDate: new Date(Date.UTC(2026, 8, 14)),
      endDate: new Date(Date.UTC(2026, 10, 25)),
    } as never);
    const on = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(on).toMatchObject({
      timeline: { events: [{ id: "e1" }], term: { term: "26F", startLabel: "Sep 14", projects: { count: 4 } } },
    });
    vi.mocked(readOnlyRoles).mockResolvedValueOnce({ hasAlumniView: false } as never);
    const off = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    vi.mocked(currentTermStrict).mockResolvedValue(null);
    expect(off).toMatchObject({ timeline: null });
  });

  it("loads the gap to the next term and the project peers when no term is running", async () => {
    vi.mocked(currentTermStrict).mockResolvedValue(null);
    const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(res).toMatchObject({
      timeline: { term: null, gap: { next: "27W", last: "26F" }, peers: [] },
    });
  });

  it("greets alumni by the Hanover clock the hero shows, not their saved zone", async () => {
    vi.mocked(loadShellUser).mockResolvedValueOnce({
      timeZone: "Asia/Kolkata",
      birthday: null,
      alumniOnboardedAt: null,
      alumniOnboardingStep: null,
    } as never);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T01:44:00Z"));
    try {
      const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
      expect(res).toMatchObject({ greeting: "Good evening" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("loads the one-page home instead of the Baker panel when the flag is on", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValueOnce(true);
    vi.mocked(loadHomeEvents).mockResolvedValueOnce([{ id: "e1" }, { id: "e2" }, { id: "e3" }] as never);
    vi.mocked(loadProjectPeers).mockClear();
    const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(res).toMatchObject({
      alumniHome: true,
      timeline: null,
      openTo: null,
      onePage: {
        events: [{ id: "e1" }, { id: "e2" }],
        updates: [{ id: "story:s1" }],
        photos: [{ id: "g1" }],
        gap: { next: "27W" },
      },
    });
    expect(loadProjectPeers).not.toHaveBeenCalled();
  });

  it("keeps the Baker panel home while the flag is off", async () => {
    const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(res).toMatchObject({ onePage: null, timeline: { events: [{ id: "e1" }] } });
  });

  it("never shows the Baker tower home to members", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValueOnce({ hasAlumniView: false } as never);
    const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
    expect(res).toMatchObject({ alumniHome: false });
  });

  it("names the term with the week for the hero's detail line", async () => {
    vi.mocked(currentTermStrict).mockResolvedValueOnce({
      code: "26F",
      startDate: new Date(Date.UTC(2026, 8, 14)),
      endDate: new Date(Date.UTC(2026, 10, 25)),
    } as never);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-10T15:00:00Z"));
    try {
      const res = await loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
      expect(res).toMatchObject({ week: { term: "26F" } });
    } finally {
      vi.useRealTimers();
    }
  });

  describe("week badge", () => {
    const fall = { code: "26F", startDate: new Date(Date.UTC(2026, 8, 14)), endDate: new Date(Date.UTC(2026, 10, 25)) };
    const load = (url: string) =>
      loader({ request: new Request(url), params: {}, context: {} } as never);

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-10T15:00:00Z"));
      vi.mocked(currentTermStrict).mockResolvedValueOnce(fall as never);
    });
    afterEach(() => vi.useRealTimers());

    it("shows this week without a preview", async () => {
      expect(await load("http://localhost/")).toMatchObject({
        background: "bug-hunt",
        week: { index: 9, dates: "Nov 9 – 13" },
      });
    });

    it("shows the previewed week's number and dates with its title", async () => {
      expect(await load("http://localhost/?background=build")).toMatchObject({
        background: "build",
        milestoneTitle: "Build",
        week: { index: 5, dates: "Oct 12 – 16" },
      });
    });

    it("drops the badge for a previewed week from before the term", async () => {
      expect(await load("http://localhost/?background=deep-space")).toMatchObject({
        background: "deep-space",
        week: null,
      });
    });

    it("ignores an unknown preview", async () => {
      expect(await load("http://localhost/?background=nope")).toMatchObject({
        background: "bug-hunt",
        week: { index: 9 },
      });
    });
  });
});

describe("home loader alumni profile", () => {
  const run = () => loader({ request: new Request("http://localhost/"), params: {}, context: {} } as never);
  const shellUser = (extra: object) =>
    vi.mocked(loadShellUser).mockResolvedValue({ timeZone: "America/New_York", birthday: null, ...extra } as never);

  beforeEach(() => {
    vi.mocked(loadLabProgress).mockClear();
    vi.mocked(readOnlyRoles).mockResolvedValue({ hasAlumniView: true } as never);
    shellUser({ alumniOnboardedAt: null, alumniOnboardingStep: null });
  });

  it("is empty-stepped for an alum with nothing saved", async () => {
    expect(await run()).toMatchObject({ alumniProfile: { step: null } });
    expect(loadLabProgress).not.toHaveBeenCalled();
  });

  it("returns the saved form step without lab progress", async () => {
    shellUser({ alumniOnboardedAt: null, alumniOnboardingStep: "about" });
    const res = (await run()) as { alumniProfile: object };
    expect(res.alumniProfile).toEqual({ step: "about" });
  });

  it("adds lab progress for the lab step", async () => {
    shellUser({ alumniOnboardedAt: null, alumniOnboardingStep: "lab" });
    const res = (await run()) as { alumniProfile: object };
    expect(res.alumniProfile).toEqual({ step: "lab", labAnswered: 5, labTotal: 18 });
  });

  it("is null once onboarded, and the Open to strip takes its place", async () => {
    shellUser({ alumniOnboardedAt: new Date(), alumniOnboardingStep: "openTo" });
    expect(await run()).toMatchObject({
      alumniProfile: null,
      openTo: { coffeeChats: false, resumeReviews: true, mentoring: false, speaking: false },
    });
  });

  it("leaves out the Open to strip while onboarding is unfinished", async () => {
    expect(await run()).toMatchObject({ openTo: null });
  });

  it("is null for someone who is not an alum", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ hasAlumniView: false } as never);
    shellUser({ alumniOnboardedAt: null, alumniOnboardingStep: null });
    expect(await run()).toMatchObject({ alumniProfile: null });
  });
});
