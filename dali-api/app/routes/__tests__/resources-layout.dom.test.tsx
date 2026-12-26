// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { renderDom, click } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/resources/lib/resources.server", () => ({ loadHubShell: vi.fn() }));
vi.mock("~/lib/collabAuth.server", () => ({}));
vi.mock("~/lib/link-preview-limit.server", () => ({}));
vi.mock("~/lib/collab-token.server", () => ({}));
vi.mock("~/lib/ai.server", () => ({ isAiEnabled: () => false }));
const editor = vi.hoisted(() => ({ insertBlocks: vi.fn(() => []), setTextCursorPosition: vi.fn(), focus: vi.fn() }));
vi.mock("~/components/doc", async () => {
  const { useEffect } = await import("react");
  const DocEditor = ({ collab, initialContent, onEditorReady }: { collab?: { documentName: string }; initialContent?: unknown; onEditorReady?: (e: unknown) => void }) => {
    const text = collab?.documentName ?? JSON.stringify(initialContent);
    useEffect(() => onEditorReady?.({ ...editor, document: [{ type: "heading", content: `written in ${text}` }] }), [text]);
    return <div data-testid="editor">{text}</div>;
  };
  return { DocEditor, uploadEditorImage: vi.fn() };
});
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm, alert: vi.fn(), prompt: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));

import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import Layout from "../resources-layout";
import Resources from "../resources.$pageId";

const hub = { id: "p1", title: "Design", coverUrl: "pattern:petal-ledger?d=frame,seal&c=plum", published: true, domainId: "d1" };
const resources = { docIds: [] as string[], page: { id: "p1", title: "Design", published: true, contentJson: [] }, canEdit: true, aiEnabled: false, collabToken: "t", currentUserId: "u1", userName: "Ada" };

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  return (
    <>
      <div data-bar="status" ref={statusRef} />
      <div data-bar="actions" ref={actionsRef} />
    </>
  );
}
const WithPageMenu = () => (
  <PageBarSlotProvider>
    <Bar />
    <OverflowMenu />
    <Layout />
  </PageBarSlotProvider>
);
const menuButton = (c: HTMLElement) => c.querySelector<HTMLElement>('button[aria-label="More actions"]');
function openDetails(c: HTMLElement) {
  click(menuButton(c)!);
  click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((r) => r.textContent === "Edit hub details")!);
}

type Result = Record<string, unknown>;
function mount(
  path: string,
  over: { pageData?: Partial<typeof resources.page>; canEdit?: boolean; hub?: Partial<typeof hub>; collabToken?: string | null; domains?: { id: string; name: string; taken: boolean }[] | null; layoutAction?: (args: { request: Request }) => Result | Promise<Result>; pageAction?: (args: { request: Request }) => Result | Promise<Result> } = {},
) {
  const router = createMemoryRouter(
    [
      {
        path: "/resources/:pageId",
        Component: WithPageMenu,
        loader: () => ({ hub: { ...hub, ...over.hub }, canEdit: over.canEdit ?? true, domains: over.domains ?? null }),
        action: over.layoutAction,
        children: [
          { path: "docs/:docId", Component: () => null },
          { index: true, Component: Resources, action: over.pageAction, loader: ({ params }) => ({ ...resources, page: { ...resources.page, id: params.pageId!, contentJson: [{ type: "paragraph", content: `saved ${params.pageId}` }], ...over.pageData }, canEdit: over.canEdit ?? true, collabToken: over.collabToken === undefined ? "t" : over.collabToken }) },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const view = renderDom(<RouterProvider router={router} />);
  return { router, ...view };
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const bar = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-bar="actions"]')!;
const barStatus = (c: HTMLElement) => c.querySelector('[data-bar="status"]')!.textContent;
const barButtons = (c: HTMLElement) => [...bar(c).querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());

beforeEach(() => {
  toast.success.mockReset();
  toast.error.mockReset();
  confirm.mockReset();
});

describe("writing in a hub", () => {
  beforeEach(() => editor.insertBlocks.mockClear());

  it("adds a line from the empty space under the words, not from the page bar", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    for (const span of container.querySelectorAll('[data-bar="status"] span')) click(span);
    expect(editor.insertBlocks).not.toHaveBeenCalled();
    click(container.querySelector("[data-testid=editor]")!.closest(".hub-rise")!);
    expect(editor.insertBlocks).toHaveBeenCalledOnce();
  });

  it("starts the next hub fresh when the last one was being previewed", async () => {
    const { container, router } = mount("/resources/p1");
    await settle();
    click([...bar(container).querySelectorAll("button")].find((b) => b.textContent?.trim() === "Preview")!);
    expect(container.querySelector("[data-testid=editor]")!.textContent).toContain("written in");
    await act(async () => void (await router.navigate("/resources/p2")));
    await settle();
    expect(barButtons(container)).toEqual(["Preview"]);
    expect(container.querySelector("[data-testid=editor]")!.textContent).toContain("p2");
    expect(container.querySelector("[data-testid=editor]")!.textContent).not.toContain("p1");
  });
});

describe("Resources layout", () => {
  it("puts the title and cover in the band", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    const band = container.querySelector('[data-testid="hub-band"]')!;
    expect(band.querySelector("h1")?.textContent).toBe("Design");
    expect(band.textContent).toContain("Design");
    expect(band.querySelector("svg")).not.toBeNull();
    expect((band as HTMLElement).style.backgroundColor).toBe("var(--art-plum)");
  });

  it("has no tab row, only the editor bar", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelector('[data-slot="tabs"]')).toBeNull();
    expect(barButtons(container)).toEqual(["Preview"]);
  });

  it("renders Preview, and no Update or Delete button, for a published hub", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    expect(barButtons(container)).toContain("Preview");
    expect(barButtons(container)).not.toContain("Delete");
    expect(barButtons(container)).not.toContain("Update");
    expect(barButtons(container)).not.toContain("Publish");
    expect(barStatus(container)).toContain("Live");
  });

  it("swaps Preview for Keep editing while previewing", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    click([...bar(container).querySelectorAll("button")].find((b) => b.textContent?.trim() === "Preview")!);
    expect(barButtons(container)).toEqual(["Keep editing"]);
    expect(barStatus(container)).not.toContain("Saved");
  });

  it("offers Publish on a draft hub", async () => {
    const { container } = mount("/resources/p1", { hub: { published: false }, pageData: { published: false } });
    await settle();
    expect(barButtons(container)).toContain("Publish");
    expect(barStatus(container)).toContain("Draft");
    expect(container.querySelector('[data-testid="hub-band"]')!.textContent).not.toContain("Draft");
  });

  it("gives a viewer who can't edit no Resources actions", async () => {
    const { container } = mount("/resources/p1", { canEdit: false, collabToken: null });
    await settle();
    expect(barButtons(container)).toEqual([]);
  });

  it("has nothing in the page menu for a viewer who can't edit", async () => {
    const { container } = mount("/resources/p1", { canEdit: false });
    await settle();
    expect(menuButton(container)).toBeNull();
  });

  it("opens the hub details editor from the page menu", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    openDetails(container);
    expect((document.body.querySelector("input") as HTMLInputElement).value).toBe("Design");
    expect(document.body.textContent).toContain("Edit hub details");
  });

  it.each([
    [true, "delete"],
    [false, null],
  ])("deletes from the page menu only once confirmed (%s)", async (answer, intent) => {
    confirm.mockResolvedValue(answer);
    let sent: FormDataEntryValue | null = null;
    const { container } = mount("/resources/p1", {
      pageAction: async ({ request }) => {
        sent = (await request.formData()).get("intent");
        return {};
      },
    });
    await settle();
    click(menuButton(container)!);
    click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((r) => r.textContent === "Delete hub")!);
    await settle();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Delete “Design”?", tone: "destructive" }));
    expect(sent).toBe(intent);
  });

  it("lets an editor move the hub to another domain from the details editor", async () => {
    let sent: FormData | null = null;
    const { container } = mount("/resources/p1", {
      domains: [
        { id: "d1", name: "Design", taken: false },
        { id: "d2", name: "Dev", taken: true },
        { id: "d3", name: "Product", taken: false },
      ],
      layoutAction: async ({ request }) => {
        sent = await request.formData();
        return { ok: true };
      },
    });
    await settle();
    openDetails(container);
    const picker = document.body.querySelector<HTMLElement>('[aria-label="Domain"]')!;
    expect(picker.textContent).toContain("Design");
    click(picker);
    await settle();
    click([...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.includes("Product"))!);
    click([...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save")!);
    await settle();
    expect(sent!.get("domainId")).toBe("d3");
  });

  it("shows no domain picker when the editor can't move the hub", async () => {
    const { container } = mount("/resources/p1");
    await settle();
    openDetails(container);
    expect(document.body.querySelector('[aria-label="Domain"]')).toBeNull();
  });

  it("marks a draft hub in the band while reading one of its docs", async () => {
    const { container } = mount("/resources/p1/docs/d1", { hub: { published: false } });
    await settle();
    expect(container.querySelector('[data-testid="hub-band"]')?.textContent).toContain("Draft");
  });

  it("does not show an old save error when the editor is opened again", async () => {
    const { container } = mount("/resources/p1", { layoutAction: () => ({ error: "Title is taken." }) });
    await settle();
    openDetails(container);
    click([...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save")!);
    await settle();
    expect(document.body.textContent).toContain("Title is taken.");
    click([...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Cancel")!);
    await settle();
    openDetails(container);
    expect(document.body.textContent).not.toContain("Title is taken.");
  });

  it("says changes show to members after a draft is published", async () => {
    const { container } = mount("/resources/p1", { pageData: { published: false }, pageAction: () => ({ ok: true }) });
    await settle();
    click([...bar(container).querySelectorAll("button")].find((b) => b.textContent?.trim() === "Publish")!);
    expect(toast.success).not.toHaveBeenCalled();
    await settle();
    expect(toast.success).toHaveBeenCalledWith("Hub published. Changes now show to members as you edit.");
  });

  it("shows an error when publishing fails", async () => {
    const { container } = mount("/resources/p1", { pageData: { published: false }, pageAction: () => ({ error: "x" }) });
    await settle();
    click([...bar(container).querySelectorAll("button")].find((b) => b.textContent?.trim() === "Publish")!);
    await settle();
    expect(toast.error).toHaveBeenCalledWith("Couldn't publish. Try again.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
