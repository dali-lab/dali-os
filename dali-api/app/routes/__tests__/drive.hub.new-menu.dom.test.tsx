// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true), redirectPartnerToPortal: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({ loadDriveScopes: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/drive/lib/drive-hub.server", () => ({
  loadProjectWorkspaces: vi.fn(),
  loadEducationWorkspaces: vi.fn(),
  loadAllDocTags: vi.fn(),
  loadItemTagIds: vi.fn(),
}));

const prompt = vi.fn();
const toastError = vi.fn();
const toastInfo = vi.fn();
const flags = vi.hoisted(() => ({ on: new Set<string>() }));
const pptx = vi.hoisted(() => ({
  parsePptxFile: vi.fn(),
  uploadImages: vi.fn(),
  stashImport: vi.fn(),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ prompt }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: toastInfo }) }));
vi.mock("~/components/FeatureFlags", async (orig) => ({ ...(await orig<object>()), useFeatureFlag: (key: string) => flags.on.has(key) }));
vi.mock("~/components/doc/upload", () => ({ uploadEditorImage: vi.fn(), uploadErrorMessage: (e: Error) => e.message }));
vi.mock("~/components/slides/pptx/pending-import", () => ({ stashImport: pptx.stashImport }));
vi.mock("~/components/slides/pptx/import-client", async (orig) => ({
  ...(await orig<object>()),
  parsePptxFile: pptx.parsePptxFile,
  uploadImages: pptx.uploadImages,
}));

import { NewMenu, notebookPlacement } from "~/components/drive/NewMenu";
import { makeScopeActions } from "~/components/drive/scope-actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Scope = Parameters<typeof notebookPlacement>[0];

const scope = (over: { id: string; rootFolderId?: string | null; items?: unknown[] }): Scope =>
  ({ label: over.id, iconEmoji: null, items: [], rootFolderId: null, ...over }) as unknown as Scope;

const node = (id: string, parentFolderId: string | null) => ({ id, parentFolderId, type: "doc" });

const projectsGroup = scope({ id: "projects", items: [node("proj-1", null), node("sub", "proj-1")] });

let container: HTMLDivElement | undefined;
let root: Root | undefined;
const assign = vi.fn();
const onCreated = vi.fn();
const onOpen = vi.fn();
const originalLocation = window.location;

beforeEach(() => {
  prompt.mockReset();
  toastError.mockReset();
  toastInfo.mockReset();
  flags.on.clear();
  assign.mockReset();
  onCreated.mockReset();
  onOpen.mockReset();
  Object.defineProperty(window, "location", { configurable: true, value: { assign } });
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
  vi.unstubAllGlobals();
});

async function mountMenu(s: Scope, currentFolderId: string | null = null, actions: object = {}, canManageAgreements = false) {
  container = document.createElement("div");
  document.body.appendChild(container);
  const mounted = createRoot(container);
  root = mounted;
  await act(async () => {
    mounted.render(
      createElement(NewMenu, {
        scope: s,
        actions: actions as never,
        canManageAgreements,
        onUploadClick: () => {},
        uploading: false,
        onTemplate: () => {},
        currentFolderId,
        onCreated,
      }),
    );
  });
  await act(async () => {
    document.querySelector<HTMLElement>(`[data-testid="drive-new-menu-${s.id}"]`)!.click();
  });
}

const notebookItem = (id: string) => document.querySelector<HTMLElement>(`[data-testid="drive-new-notebook-${id}"]`);

async function choose(id: string) {
  await act(async () => {
    notebookItem(id)!.closest<HTMLElement>('[role="menuitem"]')!.click();
  });
}

describe("notebookPlacement", () => {
  it("places a lab notebook in the lab workspace at the top level", () => {
    expect(notebookPlacement(scope({ id: "lab" }), null)).toEqual({
      kind: "ready",
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: null,
    });
  });

  it("nests a Core notebook under the Core root folder, or the open folder", () => {
    const core = scope({ id: "core", rootFolderId: "core-root" });
    expect(notebookPlacement(core, null)).toMatchObject({ workspaceType: "Core", parentPageId: "core-root" });
    expect(notebookPlacement(core, "f1")).toMatchObject({ workspaceType: "Core", parentPageId: "f1" });
  });

  it("places a project notebook in that project", () => {
    expect(notebookPlacement(scope({ id: "p1" }), "f1")).toEqual({
      kind: "ready",
      workspaceType: "Project",
      workspaceId: "p1",
      parentPageId: "f1",
    });
  });

  it("resolves the project from the open folder inside the Projects group", () => {
    expect(notebookPlacement(projectsGroup, "proj-1")).toEqual({
      kind: "ready",
      workspaceType: "Project",
      workspaceId: "proj-1",
      parentPageId: null,
    });
    expect(notebookPlacement(projectsGroup, "sub")).toMatchObject({ workspaceId: "proj-1", parentPageId: "sub" });
  });

  it("asks for a project at the Projects group root", () => {
    expect(notebookPlacement(projectsGroup, null)).toEqual({ kind: "blocked", reason: "Open a project first" });
  });

  it.each(["mine", "education"])("is unavailable in %s", (id) => {
    expect(notebookPlacement(scope({ id }), null)).toEqual({ kind: "unavailable" });
  });
});

describe("New menu: New notebook", () => {
  it.each(["lab", "core", "mentorship", "p1"])("is offered in %s", async (id) => {
    await mountMenu(scope({ id }));
    expect(notebookItem(id)).not.toBeNull();
  });

  it.each(["mine", "education"])("is absent in %s", async (id) => {
    await mountMenu(scope({ id }));
    expect(document.querySelector(`[data-testid="drive-new-doc-${id}"]`)).not.toBeNull();
    expect(notebookItem(id)).toBeNull();
  });

  it("is disabled with a reason at the Projects group root", async () => {
    await mountMenu(projectsGroup, null);
    expect(notebookItem("projects")!.textContent).toContain("Open a project first");
    const item = notebookItem("projects")!.closest('[role="menuitem"]')!;
    expect(item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true").toBe(true);
  });

  it("sits right after New whiteboard", async () => {
    await mountMenu(scope({ id: "lab" }));
    const labels = Array.from(document.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent);
    expect(labels.indexOf("New notebook")).toBe(labels.indexOf("New whiteboard") + 1);
  });

  it("posts a lab notebook and reveals it in place", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "nb1" }) });
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue("  Weekly  ");
    await mountMenu(scope({ id: "lab" }), "f1");
    await choose("lab");
    expect(prompt).toHaveBeenCalledWith(expect.objectContaining({ title: "New notebook", defaultValue: "New notebook" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/notebooks");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      title: "Weekly",
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: "f1",
      templatePageId: null,
    });
    expect(onCreated).toHaveBeenCalledWith("nb1");
    expect(assign).not.toHaveBeenCalled();
  });

  it("posts a project notebook with the project id", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "nb2" }) });
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue("Sprint log");
    await mountMenu(scope({ id: "p1" }));
    await choose("p1");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      title: "Sprint log",
      workspaceType: "Project",
      workspaceId: "p1",
      parentPageId: null,
    });
    expect(onCreated).toHaveBeenCalledWith("nb2");
  });

  it("posts nothing when the name prompt is cancelled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue(null);
    await mountMenu(scope({ id: "lab" }));
    await choose("lab");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("shows the server's message and stays put when the create fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Folder is too deeply nested" }) }),
    );
    prompt.mockResolvedValue("Deep");
    await mountMenu(scope({ id: "lab" }));
    await choose("lab");
    expect(toastError).toHaveBeenCalledWith("Folder is too deeply nested");
    expect(assign).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe("New menu: creating in place", () => {
  const toastSuccess = vi.fn();
  const revalidate = vi.fn();
  const actionsFor = (id: string) =>
    makeScopeActions({
      scope: scope({ id }) as never,
      currentFolderId: "f1",
      toast: { error: toastError, success: toastSuccess } as never,
      driveNameOf: () => "Lab-wide",
      revalidate,
      onCreated,
      onOpen,
      hiding: { hide: vi.fn() },
      history: {} as never,
    });

  beforeEach(() => {
    toastSuccess.mockReset();
    revalidate.mockReset();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "new1" }) }));
  });

  it.each([
    ["document", "createDoc", "/documents/new1"],
    ["whiteboard", "createWhiteboard", "/whiteboard/new1"],
  ] as const)("a new %s is created without a prompt and opened at once", async (_kind, method, href) => {
    await actionsFor("lab")[method]();
    expect(prompt).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledWith(href);
    expect(onCreated).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("a new folder is created as New folder, revealed, and renamed in place", async () => {
    await actionsFor("lab").createFolder();
    expect(prompt).not.toHaveBeenCalled();
    expect(JSON.parse((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body)).toMatchObject({ title: "New folder", kind: "Folder" });
    expect(onCreated).toHaveBeenCalledWith("new1", { rename: true });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("createSlides with a preset name skips the prompt, returns the id and leaves navigation to the caller", async () => {
    expect(await actionsFor("lab").createSlides("From file")).toBe("new1");
    expect(prompt).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
    expect(JSON.parse((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body)).toMatchObject({ title: "From file", kind: "Slides" });
  });

  it("createSlides without a name creates the deck and opens it", async () => {
    expect(await actionsFor("lab").createSlides()).toBe("new1");
    expect(prompt).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledWith("/slides/new1");
  });

  it.each(["createDoc", "createFolder", "createWhiteboard"] as const)("%s opens and reveals nothing when the create fails", async (method) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "nope" }) }));
    await actionsFor("lab")[method]();
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalled();
  });

  it.each(["createDoc", "createFolder", "createWhiteboard"] as const)(
    "%s toasts the server's name-clash message",
    async (method) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "A folder named “Thing” already exists here" }) }),
      );
      await actionsFor("lab")[method]();
      expect(toastError).toHaveBeenCalledWith("A folder named “Thing” already exists here");
      expect(onCreated).not.toHaveBeenCalled();
    },
  );

  it("a new form still opens its editor", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, formId: "form1" }) }));
    prompt.mockResolvedValue("Survey");
    await mountMenu(scope({ id: "lab" }));
    await act(async () => {
      document.querySelector<HTMLElement>('[data-testid="drive-new-form"]')!.closest<HTMLElement>('[role="menuitem"]')!.click();
    });
    expect(assign).toHaveBeenCalledWith("/forms/edit/form1");
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe("New menu: agreements and rubrics", () => {
  const entry = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  const click = async (testId: string) => {
    await act(async () => {
      entry(testId)!.closest<HTMLElement>('[role="menuitem"]')!.click();
    });
  };
  const posted = (fetchMock: ReturnType<typeof vi.fn>) => {
    const [url, init] = fetchMock.mock.calls[0];
    return { url, body: Object.fromEntries((init.body as FormData).entries()) };
  };

  it.each([
    ["core", true, true],
    ["lab", false, false],
    ["mentorship", false, false],
  ])("in %s offers agreement=%s, rubric=%s to Core", async (id, agreement, rubric) => {
    await mountMenu(scope({ id }), null, {}, true);
    expect(!!entry("drive-new-agreement")).toBe(agreement);
    expect(!!entry("drive-new-rubric")).toBe(rubric);
  });

  it("offers neither to someone who can't manage agreements", async () => {
    await mountMenu(scope({ id: "core" }));
    expect(entry("drive-new-rubric")).toBeNull();
    expect(entry("drive-new-agreement")).toBeNull();
  });

  it("creates a rubric in the open folder and opens its editor", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, rubricId: "r1" }) });
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue("  Design rubric ");
    await mountMenu(scope({ id: "core", rootFolderId: "core-root" }), "sub", {}, true);
    await click("drive-new-rubric");
    expect(posted(fetchMock)).toEqual({ url: "/api/rubrics", body: { name: "Design rubric", folderPageId: "sub" } });
    expect(assign).toHaveBeenCalledWith("/hiring/rubrics/r1");
  });

  it("files a rubric at the Core root when no folder is open, and the server puts it in the Hiring folder", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, rubricId: "r1" }) });
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue("Design rubric");
    await mountMenu(scope({ id: "core", rootFolderId: "core-root" }), null, {}, true);
    await click("drive-new-rubric");
    expect(posted(fetchMock).body.folderPageId).toBe("core-root");
  });

  it("says so and stays put when the rubric can't be created", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Forbidden" }) }));
    prompt.mockResolvedValue("Design rubric");
    await mountMenu(scope({ id: "core" }), null, {}, true);
    await click("drive-new-rubric");
    expect(toastError).toHaveBeenCalledWith("Couldn't create the rubric");
    expect(assign).not.toHaveBeenCalled();
  });

  it("posts nothing when the rubric name prompt is cancelled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue(null);
    await mountMenu(scope({ id: "core" }), null, {}, true);
    await click("drive-new-rubric");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates an agreement in the open folder", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, redirected: true, url: "http://x/core/agreements/a1" });
    vi.stubGlobal("fetch", fetchMock);
    prompt.mockResolvedValue("NDA");
    await mountMenu(scope({ id: "core", rootFolderId: "core-root" }), "legal", {}, true);
    await click("drive-new-agreement");
    const { url, body } = posted(fetchMock);
    expect(url).toBe("/core/agreements");
    expect(body).toMatchObject({ intent: "create", name: "NDA", folderPageId: "legal" });
    expect(assign).toHaveBeenCalledWith("http://x/documents/agreement/a1");
  });
});

const deckSub = () => [...document.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')].find((b) => b.textContent?.includes("New slide deck")) ?? null;
const openDecks = async () => {
  await act(async () => deckSub()!.click());
};

describe("New menu: New slide deck submenu", () => {
  it("groups blank, template and PowerPoint decks under one entry", async () => {
    flags.on.add("drive-slides");
    await mountMenu(scope({ id: "lab" }));
    expect(document.querySelector('[data-testid="drive-new-slides-lab"]')).toBeNull();
    await openDecks();
    const sub = document.querySelector<HTMLElement>('[data-menu-sub]')!;
    expect([...sub.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim())).toEqual(["Blank deck", "From template", "From PowerPoint"]);
    const top = [...document.querySelectorAll('[role="menuitem"]')].filter((el) => !el.closest("[data-menu-sub]")).map((el) => el.textContent ?? "");
    expect(top.filter((t) => /deck/i.test(t))).toEqual(["New slide deck"]);
  });

  it("is not offered when slides are off", async () => {
    await mountMenu(scope({ id: "lab" }));
    expect(deckSub()).toBeNull();
  });
});

describe("New menu: New deck from PowerPoint", () => {
  const item = (id = "lab") => document.querySelector(`[data-testid="drive-new-slides-pptx-${id}"]`);
  const pick = async (file: File) => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Choose a PowerPoint file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const pptxFile = (name = "Q4 review.pptx") => new File([new Uint8Array([1, 2, 3])], name);
  const slides = [{ layoutId: "content", title: [], subtitle: [], body: [], image: null, notes: "" }];

  beforeEach(() => {
    pptx.parsePptxFile.mockReset().mockResolvedValue({ slides: [], skipped: { chart: 1 } });
    pptx.uploadImages.mockReset().mockResolvedValue({ slides, skipped: { chart: 1 } });
    pptx.stashImport.mockReset().mockReturnValue(true);
  });

  it.each([
    [[], false],
    [["drive-slides"], true],
  ] as const)("flags %j: offered is %s", async (on, offered) => {
    for (const f of on) flags.on.add(f);
    await mountMenu(scope({ id: "lab" }));
    if (deckSub()) await openDecks();
    expect(item() !== null).toBe(offered);
  });

  it("creates a deck named after the file and hands it the prepared slides", async () => {
    flags.on.add("drive-slides");
    const createSlides = vi.fn().mockResolvedValue("deck1");
    await mountMenu(scope({ id: "lab" }), null, { createSlides });
    await pick(pptxFile());
    expect(createSlides).toHaveBeenCalledWith("Q4 review");
    expect(pptx.stashImport).toHaveBeenCalledWith("deck1", { slides, skipped: { chart: 1 } });
    expect(onCreated).toHaveBeenCalledWith("deck1");
  });

  it("rejects a file that isn't a .pptx before reading it", async () => {
    flags.on.add("drive-slides");
    const createSlides = vi.fn();
    await mountMenu(scope({ id: "lab" }), null, { createSlides });
    await pick(pptxFile("notes.pdf"));
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining(".pptx"));
    expect(pptx.parsePptxFile).not.toHaveBeenCalled();
    expect(createSlides).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("creates no deck when the file can't be read", async () => {
    flags.on.add("drive-slides");
    pptx.parsePptxFile.mockRejectedValue(new Error("That file couldn't be read."));
    const createSlides = vi.fn();
    await mountMenu(scope({ id: "lab" }), null, { createSlides });
    await pick(pptxFile());
    expect(createSlides).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("That file couldn't be read.", expect.anything());
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("opens the empty deck and says so when the slides can't be carried over", async () => {
    flags.on.add("drive-slides");
    pptx.stashImport.mockReturnValue(false);
    await mountMenu(scope({ id: "lab" }), null, { createSlides: vi.fn().mockResolvedValue("deck2") });
    await pick(pptxFile());
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Import slides"), expect.anything());
    expect(onCreated).toHaveBeenCalledWith("deck2");
  });

  it("stops when the deck can't be created", async () => {
    flags.on.add("drive-slides");
    await mountMenu(scope({ id: "lab" }), null, { createSlides: vi.fn().mockResolvedValue(null) });
    await pick(pptxFile());
    expect(pptx.stashImport).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });
});
