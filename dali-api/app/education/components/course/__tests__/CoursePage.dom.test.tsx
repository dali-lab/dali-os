// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

vi.mock("~/education/components/CourseHub", () => ({ CourseHub: (p: { headerAction?: React.ReactNode }) => <div>hub{p.headerAction}</div> }));
vi.mock("~/education/components/OfferingSignUpPage", () => ({
  OfferingSignUpPage: (p: { headerAction?: React.ReactNode }) => <div>sign up{p.headerAction}</div>,
}));
vi.mock("~/education/components/manage/ManageCourse", () => ({ ManageCourse: () => <div>manage</div> }));

import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { MEMBER_SURFACE } from "~/education/lib/offering-surface";
import { CoursePage } from "../CoursePage";

const show = (data: object) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CoursePage surface={MEMBER_SURFACE} data={{ course: { id: "o1" }, preview: false, ...data } as never} />
    </MemoryRouter>,
  );

it.each(["student", "sign-up"])("offers Manage on the %s page only to someone who also runs the course", (view) => {
  expect(show({ view, ownPlace: true })).toContain('href="/education/o1?as=manage"');
  expect(show({ view, ownPlace: false })).not.toContain("Manage");
});
