// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoutesStub, Link } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/education/lib/course-page.server", () => ({ loadCoursePage: vi.fn(), runCourseAction: vi.fn() }));
const upload = vi.hoisted(() => vi.fn());
vi.mock("~/education/lib/upload-offering-image", () => ({ OFFERING_IMAGE_ACCEPT: "image/png", uploadOfferingImage: upload }));
vi.mock("~/education/components/manage/ManageCourse", async () => {
  const { OfferingPhotosField } = await vi.importActual<typeof import("~/education/components/OfferingPhotos")>("~/education/components/OfferingPhotos");
  return { ManageCourse: ({ data }: { data: { photos: { key: string; src: string }[] } }) => <OfferingPhotosField photos={data.photos} /> };
});
vi.mock("~/education/components/OfferingSignUpPage", () => ({
  OfferingSignUpPage: ({ course }: { course: { id: string } }) => <p>Draft for {useState(course.id)[0]}</p>,
}));
vi.mock("~/components/doc", () => ({
  countWords: () => 1,
  DocEditor: ({ initialContent }: { initialContent: string }) => <p>{useState(initialContent)[0]}</p>,
}));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { AssignmentView } from "~/education/components/AssignmentView";
import { OfferingPageView } from "~/education/components/OfferingPageView";
import { MEMBER_SURFACE } from "~/education/lib/offering-surface";
import PortalCourse from "~/routes/portal.education.$offeringId";
import MemberCourse from "../education.$offeringId";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const press = async (label: string) => {
  const el = Array.from(document.body.querySelectorAll<HTMLElement>("a, button")).filter(
    (b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === label,
  );
  await act(async () => el.at(-1)!.click());
  await settle();
};
const text = () => document.body.textContent ?? "";

async function open(path: string, Page: React.ComponentType, load: (id: string) => unknown) {
  const posts: { id: string; form: FormData }[] = [];
  const Stub = createRoutesStub([
    {
      path,
      Component: () => (
        <>
          <Page />
          <Link to={path.replace(":id", "b")}>Go to b</Link>
        </>
      ),
      loader: ({ params }) => load(params.id!),
      action: async ({ params, request }) => {
        posts.push({ id: params.id!, form: await request.formData() });
        return { ok: true };
      },
    },
  ]);
  renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={[path.replace(":id", "a")]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
  return posts;
}

const photo = (name: string) => ({ key: `offering-photos/${name}`, src: `https://cdn.test/${name}.png` });
const images = () => Array.from(document.body.querySelectorAll("img")).map((i) => i.getAttribute("src"));

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("going straight from one course to another", () => {
  it("shows and saves the new course's own photos", async () => {
    const posts = await open("/education/:id", MemberCourse, (id) => ({
      view: "manage",
      course: { id },
      ownPlace: false,
      manage: { photos: [photo(`${id}-1`), photo(`${id}-2`)] },
    }));
    await press("Go to b");
    expect(images()).toEqual(["https://cdn.test/b-1.png", "https://cdn.test/b-2.png"]);
    await press("Remove photo");
    await press("Remove");
    expect(posts.map((p) => [p.id, p.form.getAll("photoKey")])).toEqual([["b", ["offering-photos/b-1"]]]);
  });

  it.each([
    ["member", "/education/:id", MemberCourse],
    ["portal", "/portal/education/:id", PortalCourse],
  ])("starts the %s page over", async (_name, path, Page) => {
    await open(path, Page, (id) => ({ view: "sign-up", course: { id }, preview: false, ownPlace: false, signUp: {} }));
    expect(text()).toContain("Draft for a");
    await press("Go to b");
    expect(text()).toContain("Draft for b");
  });
});

describe("going straight from one piece of course work to another", () => {
  it("shows and resubmits the new assignment's own answer", async () => {
    const { useLoaderData } = await import("react-router");
    const posts = await open(
      "/education/o1/assignments/:id",
      () => <AssignmentView {...useLoaderData<React.ComponentProps<typeof AssignmentView>>()} />,
      (id) => ({
        surface: MEMBER_SURFACE,
        assignment: { id, title: `Assignment ${id}`, dueAt: null, submissionType: "Text", instructionsContent: null },
        submission: { textContent: `Answer ${id}`, files: [], submittedAt: "2026-05-01T12:00:00Z", gradedAt: null, grade: null, feedbackText: null },
        canSubmit: true,
        collabToken: null,
        userName: "Ada",
      }),
    );
    await press("Go to b");
    expect(document.body.querySelector("textarea")!.value).toBe("Answer b");
    await press("Resubmit");
    expect(posts.map((p) => [p.id, p.form.get("textContent")])).toEqual([["b", "Answer b"]]);
  });

  it("shows the new material page's own text", async () => {
    const { useLoaderData } = await import("react-router");
    await open(
      "/education/o1/page/:id",
      () => <OfferingPageView {...useLoaderData<React.ComponentProps<typeof OfferingPageView>>()} />,
      (id) => ({
        surface: MEMBER_SURFACE,
        page: { id, title: "Notes", studentEditable: false, content: `Text of ${id}` },
        collabToken: null,
        userName: "Ada",
        isManager: false,
      }),
    );
    expect(text()).toContain("Text of a");
    await press("Go to b");
    expect(text()).toContain("Text of b");
    expect(text()).not.toContain("Text of a");
  });
});
