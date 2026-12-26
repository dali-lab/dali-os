// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoutesStub } from "react-router";
import { renderDom, click } from "~/test-utils/render";
import { DialogProvider } from "~/components/ui/dialog";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: unknown }) => children }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("~/components/FavoriteStar", () => ({ FavoriteStar: () => null }));

import { ManageAssignments, ManageMaterials, type ManageAssignment } from "../ManageCourseContent";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const folder = (id: string, title: string, children: { id: string; title: string; sessionId: null }[] = []) => ({
  id,
  title,
  isFolder: true,
  sessionId: null,
  children,
});
const page = (id: string, title: string) => ({ id, title, isFolder: false, sessionId: null, children: [] });

async function mount(props: Partial<Parameters<typeof ManageMaterials>[0]>) {
  const posted: Record<string, string>[] = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <DialogProvider>
          <ManageMaterials offeringId="o1" materials={[]} workspaceDocs={[]} {...props} />
        </DialogProvider>
      ),
      action: async ({ request }) => {
        posted.push(Object.fromEntries((await request.formData()) as unknown as Iterable<[string, string]>));
        return null;
      },
    },
  ]);
  const view = renderDom(<Stub initialEntries={["/"]} />);
  await act(async () => {});
  return { container: view.container, posted };
}

function rowMenu(container: HTMLElement, title: string) {
  const row = [...container.querySelectorAll("li")].find((li) => li.textContent?.startsWith(title))!;
  return row.querySelector<HTMLButtonElement>('button[aria-label="Item actions"]')!;
}

function openMoveTo(container: HTMLElement, title: string) {
  click(rowMenu(container, title));
  const sub = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"][aria-haspopup]')].find(
    (b) => b.textContent?.includes("Move to"),
  );
  expect(sub, "Move to row").toBeTruthy();
  click(sub!);
  return [...document.querySelectorAll<HTMLElement>("[data-menu-sub] [role='menuitem']")];
}

describe("ManageMaterials Move to", () => {
  it("files a top-level material into a folder without dragging", async () => {
    const { container, posted } = await mount({ materials: [folder("f1", "Week 1"), page("p1", "Slides")] });
    const options = openMoveTo(container, "Slides");
    expect(options.map((o) => o.textContent)).toEqual(["Week 1"]);
    await act(async () => options[0].click());
    expect(posted).toEqual([{ intent: "move-page", pageId: "p1", parentPageId: "f1" }]);
  });

  it("moves a material out of its folder to the top level or another folder", async () => {
    const { container, posted } = await mount({
      materials: [folder("f1", "Week 1", [{ id: "c1", title: "Notes", sessionId: null }]), folder("f2", "Week 2")],
    });
    const options = openMoveTo(container, "Notes");
    expect(options.map((o) => o.textContent)).toEqual(["Top level", "Week 2"]);
    await act(async () => options[0].click());
    expect(posted).toEqual([{ intent: "move-page", pageId: "c1", parentPageId: "" }]);
  });

  it("moves an uploaded file into a folder", async () => {
    const { container, posted } = await mount({
      materials: [folder("f1", "Week 1")],
      files: [{ id: "file1", title: "Syllabus.pdf", href: "/f", folderPageId: null, sessionId: null }],
    });
    const options = openMoveTo(container, "Syllabus.pdf");
    await act(async () => options[0].click());
    expect(posted).toEqual([{ intent: "move-file", fileId: "file1", folderId: "f1" }]);
  });

  it("offers no Move to when the course has no folders", async () => {
    const { container } = await mount({ materials: [page("p1", "Slides")] });
    click(rowMenu(container, "Slides"));
    expect(document.body.textContent).toContain("Rename");
    expect(document.body.textContent).not.toContain("Move to");
  });
});

describe("ManageMaterials", () => {
  it("offers the four kinds of material from one button", async () => {
    const { container } = await mount({});
    expect(container.textContent).toContain("No materials yet");
    click([...container.querySelectorAll("button")].find((b) => b.textContent === "Add material")!);
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual([
      "New page",
      "New folder",
      "New shared doc",
      "Upload files",
    ]);
  });

  it("says a material belongs to the whole course until it is given a session", async () => {
    const { container, posted } = await mount({ materials: [page("p1", "Slides")], sessions: [{ id: "s1", sequence: 1 }] });
    const picker = container.querySelector<HTMLButtonElement>('button[aria-label="Shown with"]')!;
    expect(picker.textContent).toContain("Whole course");
    click(picker);
    await act(async () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === "Session 1")!.click());
    expect(posted).toEqual([{ intent: "set-material-session", pageId: "p1", sessionId: "s1" }]);
  });

  it("marks the docs students can edit", async () => {
    const { container } = await mount({ workspaceDocs: [{ id: "d1", title: "Team roster" }] });
    expect(container.querySelector("li")!.textContent).toContain("Students can edit");
  });
});

describe("ManageAssignments", () => {
  const assignment = (over: Partial<ManageAssignment> = {}): ManageAssignment => ({
    id: "a1",
    title: "Sketch",
    dueAt: "2027-01-21T23:00:00Z",
    points: 10,
    submissionType: "Link",
    instructionsDocId: null,
    sessionId: "s2",
    sessionSequence: 2,
    _count: { submissions: 8 },
    handedIn: 8,
    ...over,
  });

  async function mountAssignments(assignments: ManageAssignment[]) {
    const posted: Record<string, string>[] = [];
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => (
          <DialogProvider>
            <ManageAssignments assignments={assignments} sessions={[{ id: "s2", sequence: 2 }]} studentCount={15} collabToken={null} userName="Ada" />
          </DialogProvider>
        ),
        action: async ({ request }) => {
          posted.push(Object.fromEntries((await request.formData()) as unknown as Iterable<[string, string]>));
          return null;
        },
      },
    ]);
    renderDom(<Stub initialEntries={["/"]} />);
    await act(async () => {});
    return posted;
  }
  const byText = (label: string) => [...document.querySelectorAll<HTMLElement>("button, a, [role='menuitem']")].filter((b) => b.textContent?.trim() === label).at(-1)!;
  const menu = () => click(document.querySelector('button[aria-label="Actions for Sketch"]')!);

  it("says the session, when it is due in Eastern time and how much came in", async () => {
    await mountAssignments([assignment()]);
    const row = document.querySelector("li")!;
    expect(row.textContent).toContain("Session 2, due Thu, Jan 21, 6:00 PM ET");
    expect(row.textContent).toContain("8 of 15 handed in");
    expect(byText("Open submissions").getAttribute("href")).toBe("/education/manage/assignments/a1");
  });

  it("offers Delete only while nothing is handed in, and asks first", async () => {
    await mountAssignments([assignment()]);
    menu();
    expect(byText("Edit")).toBeTruthy();
    expect(byText("Delete")).toBeUndefined();
    document.body.innerHTML = "";
    const posted = await mountAssignments([assignment({ _count: { submissions: 0 } })]);
    menu();
    await act(async () => byText("Delete").click());
    expect(posted).toEqual([]);
    await act(async () => byText("Delete").click());
    await act(async () => {});
    expect(posted).toEqual([{ intent: "delete-assignment", assignmentId: "a1" }]);
  });

  it("edits an assignment without losing what it already says", async () => {
    const posted = await mountAssignments([assignment()]);
    await act(async () => byText("Sketch").click());
    await act(async () => byText("Save").click());
    await act(async () => {});
    expect(posted).toEqual([
      { intent: "update-assignment", assignmentId: "a1", title: "Sketch", dueAt: "2027-01-21T18:00", submissionType: "Link", points: "10" },
    ]);
  });
});
