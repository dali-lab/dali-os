// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";

let data: unknown;
vi.mock("react-router", async (orig) => ({ ...(await orig<typeof import("react-router")>()), useLoaderData: () => data }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({ listTeaching: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { listTeaching } from "~/education/lib/offerings.server";
import Teaching, { loader } from "../education.teaching";

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const course = (over: Record<string, unknown>) => ({
  id: "o1",
  title: "Intro to React",
  type: "Miniseries",
  termCode: "27W",
  iconEmoji: null,
  status: "Published",
  registrationOpensAt: at(-30),
  registrationClosesAt: at(-10),
  startsAt: at(-8),
  endsAt: at(20),
  closedOutAt: null,
  capacity: 20,
  approvedCount: 14,
  sessionCount: 6,
  pastSessionCount: 2,
  pendingCount: 0,
  setupLeft: 0,
  unmarkedPastSession: null,
  ...over,
});
const page = (rows: unknown[], isCore = false) => {
  data = { rows, isCore };
  return renderDom(<MemoryRouter><Teaching /></MemoryRouter>).container;
};
const links = (el: HTMLElement) => [...el.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);

beforeEach(() => void vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never));

it("groups courses by stage and links to what each one needs next", () => {
  const el = page([
    course({ unmarkedPastSession: { id: "s2", sequence: 2 } }),
    course({ id: "o2", title: "Old course", endsAt: at(-1) }),
  ]);
  expect([...el.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([expect.stringContaining("Running"), expect.stringContaining("Ended")]);
  expect(el.textContent).toContain("Miniseries, 27W, 2 of 6 sessions held, 14 students");
  expect(links(el)).toContainEqual(["Mark attendance, Session 2", "/education/o1?as=manage&tab=sessions&view=attendance&session=s2"]);
  expect(links(el)).toContainEqual(["Close out", "/education/o2?as=manage&tab=wrap-up"]);
});

it("says when a course needs nothing", () => {
  expect(page([course({})]).textContent).toContain("Nothing to do");
});

it("offers new courses and templates to Core only", () => {
  expect(links(page([], true)).map(([l]) => l)).toEqual(expect.arrayContaining(["Certificate templates", "New offering"]));
  expect(links(page([]))).toEqual([]);
});

it("sends anyone who doesn't teach back to Offerings", async () => {
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isInstructor: false } as never);
  const res = (await loader({ request: new Request("https://os.test/education/teaching") } as never)) as Response;
  expect(res.headers.get("Location")).toBe("/education/offerings");
  expect(listTeaching).not.toHaveBeenCalled();
});
