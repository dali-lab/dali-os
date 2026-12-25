// @vitest-environment jsdom
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { StudentDashboard, type StudentDashboardData } from "../StudentDashboard";

const paths = {
  course: (id: string) => `/education/${id}`,
  checkIn: (id: string) => `/education/check-in/${id}`,
  assignment: (o: string, a: string) => `/education/${o}/assignments/${a}`,
};
const show = (over: Partial<StudentDashboardData>) =>
  renderDom(
    <MemoryRouter>
      <StudentDashboard dashboard={{ openCheckIns: [], dueSoon: [], myCourses: [], ...over }} paths={paths} />
    </MemoryRouter>,
  ).container;

it("gives deadlines and session times in Eastern time", () => {
  const el = show({
    openCheckIns: [{ sessionId: "s1", offeringTitle: "Intro to React", sessionLabel: "Session 1", datetime: "2027-01-08T23:00:00Z", endsAt: "2027-01-09T00:30:00Z" }],
    dueSoon: [{ assignmentId: "a1", offeringId: "o1", offeringTitle: "Intro to React", title: "Landing page", dueAt: "2099-01-15T23:00:00Z" }],
    myCourses: [{ offeringId: "o1", title: "Intro to React", type: "Miniseries", attended: 1, held: 2, total: 6, nextSessionAt: "2027-01-15T23:00:00Z", isPast: false }],
  });
  const text = el.textContent!.replace(/\u202f/g, " ");
  expect(text).toMatch(/Jan 8.*6:00.*7:30 PM ET/);
  expect(text).toMatch(/due .*Jan 15.*6:00 PM ET/);
  expect(text).toMatch(/Next session .*Jan 15.*6:00 PM ET/);
  expect(el.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("50");
});

it("leaves out finished courses and empty sections", () => {
  const el = show({ myCourses: [{ offeringId: "o1", title: "Old", type: "Workshop", attended: 1, held: 1, total: 1, nextSessionAt: null, isPast: true }] });
  expect(el.textContent).toBe("");
});
