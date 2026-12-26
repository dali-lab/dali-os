// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";
import { ProjectDriveTab } from "./ProjectDriveTab";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const press = async (testId: string) => {
  const el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
  await act(async () => (el.closest<HTMLElement>('[role="menuitem"]') ?? el).click());
  await settle();
};

async function mount(reply: () => Response) {
  vi.stubGlobal("CSS", { escape: (v: string) => v });
  Element.prototype.scrollIntoView = () => {};
  const items: object[] = [];
  const fetchMock = vi.fn(async (url: string) => {
    if (String(url) !== "/api/projects/p1/documents") return new Response("{}", { status: 404 });
    const res = reply();
    if (res.ok) items.push({ type: "folder", id: "f1", title: "New folder", parentFolderId: null, iconEmoji: null, updatedAt: new Date(0), href: "/documents/f1" });
    return res;
  });
  vi.stubGlobal("fetch", fetchMock);
  const Stub = createRoutesStub([
    {
      path: "/",
      loader: () => ({ items: [...items] }),
      Component: (({ loaderData }: { loaderData: { items: object[] } }) => (
        <ProjectDriveTab
          projectId="p1"
          projectDriveScope={{ id: "p1", label: "Atlas", iconEmoji: null, rootFolderId: null, items: loaderData.items } as never}
          canEdit
          hasActivePartner={false}
        />
      )) as never,
    },
  ]);
  const { container } = renderDom(
    <DialogProvider>
      <ToastProvider>
        <Stub initialEntries={["/"]} />
      </ToastProvider>
    </DialogProvider>,
  );
  await settle();
  await press("drive-new-menu-p1");
  await press("drive-new-folder-p1");
  await settle();
  return container;
}

const names = (page: HTMLElement) => [...page.querySelectorAll("input")].map((i) => i.value);

afterEach(() => vi.unstubAllGlobals());

describe("New folder in a project's Drive tab", () => {
  it("shows the folder with its name ready to type", async () => {
    const page = await mount(() => Response.json({ id: "f1" }));
    expect(names(page)).toContain("New folder");
  });

  it("says so when it can't be made", async () => {
    const page = await mount(() => new Response("{}", { status: 403 }));
    expect(names(page)).not.toContain("New folder");
    expect(document.body.textContent).toContain("Couldn't create the folder");
  });
});
