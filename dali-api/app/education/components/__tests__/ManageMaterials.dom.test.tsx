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

import { ManageMaterials } from "../ManageCourseContent";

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
