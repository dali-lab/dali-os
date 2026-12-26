// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { renderDom, typeInto } from "~/test-utils/render";

vi.mock("@hocuspocus/provider", async () => await import("./fake-collab"));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/hooks/useIsMobile", async (original) => ({ ...(await original<object>()), useIsMobile: () => false, useMediaQuery: () => false }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { PageBarTrail } from "~/components/Breadcrumbs";
import { LeaveGuard } from "~/components/leave-guard";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { FormDetail } from "../FormDetail";
import { fillRoom, holdSync, readRoom, releaseSync, resetRooms } from "./fake-collab";

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

type Q = { key: string; type: string; required: boolean; data: { label: string } };
type StoredForm = { versions: Q[][]; draft: Q[] | null; closesAt?: string };

const q = (key: string, label: string): Q => ({ key, type: "text", required: true, data: { label } });
const alpha = q("q1", "Alpha");
const beta = q("q2", "Beta");
const gamma = q("q9", "Gamma");

const forms = new Map<string, StoredForm>();
const posts: Array<Record<string, string>> = [];
let delay = 0;
let failing: string | null = null;
let onOpen: (() => void) | null = null;

const room = (id = "f1") => `form:${id}:draft`;

function store(id: string, form: StoredForm) {
  forms.set(id, form);
  if (form.draft) fillRoom(room(id), form.draft);
}

function load(id: string, search: URLSearchParams) {
  const stored = forms.get(id)!;
  const versions = stored.versions.map((questions, i) => ({
    id: `${id}-v${i + 1}`,
    versionNumber: i + 1,
    questions,
    description: null,
    createdAt: "2026-12-20T15:00:00.000Z",
    createdByName: "Ada",
    submissionCount: 2,
    locked: false,
  }));
  const shown = search.get("tab") === "summary"
    ? (versions.find((v) => String(v.versionNumber) === search.get("version")) ?? versions.at(-1))
    : undefined;
  return {
    form: {
      id, name: `Form ${id}`, createdAt: "2026-12-20T15:00:00.000Z", published: true, publicToken: "tok", oneResponsePerMember: false,
      notifyOnSubmission: false, listed: false, opensAt: null, closesAt: stored.closesAt ?? null, folderPageId: null, rankedChoiceBlocks: [], iconEmoji: null, audience: "Members",
      draft: stored.draft && { questions: stored.draft, description: null }, versions,
    },
    terms: [], projects: [], mappedQuestions: {}, fillers: [], usages: [], managing: null, hiringLinks: [], driveCrumbs: null,
    page: { workspaceType: "Lab" }, collabToken: "token", results: null, tracker: null,
    summary: shown
      ? {
          versionId: shown.id, slotOptions: [], filterQuestions: [],
          summary: { total: 2, questions: [{ kind: "text", key: "q1", number: 1, label: `Summary of version ${shown.versionNumber}`, answered: 2, skipped: 0 }] },
        }
      : null,
  };
}

async function act_(request: Request) {
  const post = Object.fromEntries(await request.formData()) as Record<string, string>;
  posts.push(post);
  if (delay) await new Promise((r) => setTimeout(r, delay));
  if (failing === post.intent) return { error: "Nope" };
  if (post.intent === "open-version") onOpen?.();
  const form = forms.get(post.id)!;
  switch (post.intent) {
    case "save-draft":
      form.draft = JSON.parse(post.questions);
      break;
    case "update-form-window":
      form.closesAt = post.closesAt;
      break;
    case "discard-draft":
      form.draft = null;
      fillRoom(room(post.id), []);
      break;
    case "save-version":
      form.versions = [...form.versions, JSON.parse(post.questions)];
      form.draft = null;
      break;
    case "open-version": {
      if (form.draft) return { ok: true, resumed: true };
      const questions = form.versions[Number(post.versionId.split("-v")[1]) - 1]!;
      if (JSON.stringify(readRoom(room(post.id))) !== JSON.stringify(questions)) fillRoom(room(post.id), questions);
      break;
    }
  }
  return { ok: true };
}

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  return (
    <header>
      <PageBarTrail crumbs={[{ label: "Forms", to: "/forms" }, { label: "Form" }]} />
      <div ref={statusRef} />
      <div ref={actionsRef} />
      <OverflowMenu shellItems={[]} />
    </header>
  );
}

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const PAST_AUTOSAVE = 1200;

async function mount(url = "/forms/edit/f1") {
  const router = createMemoryRouter(
    [
      {
        path: "/forms/edit/:formId",
        element: (
          <ToastProvider>
            <DialogProvider>
              <LeaveGuard />
              <PageBarSlotProvider>
                <Bar />
                <main>
                  <FormDetail />
                </main>
              </PageBarSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
        loader: ({ request, params }) => load(params.formId!, new URL(request.url).searchParams),
        action: ({ request }) => act_(request),
      },
      { path: "/other", element: <p>Other page</p>, errorElement: <p>Crashed</p> },
    ],
    { initialEntries: [url] },
  );
  renderDom(<RouterProvider router={router} />);
  await wait(30);
  return router;
}

const named = (name: string | RegExp) =>
  [...document.body.querySelectorAll<HTMLElement>("button, a, [role=menuitem]")].find((el) => {
    const names = [el.textContent?.trim() ?? "", el.getAttribute("aria-label") ?? ""];
    return names.some((n) => (typeof name === "string" ? n === name : name.test(n)));
  });
async function press(name: string | RegExp) {
  const el = named(name);
  if (!el) throw new Error(`Nothing named ${name}`);
  await act(async () => {
    el.focus();
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  await wait(20);
}
const addQuestion = async () => {
  await press("Add question");
  await press("Short answer");
};
const chooseVersion = async (n: number) => {
  await press(/^(Version \d|Draft of version \d)/);
  await press(new RegExp(`^Version ${n}\\d* question|^Version ${n}(Live)?\\d+ question`));
};
const editVersion = async (n: number) => {
  await press(/^(Version \d|Draft of version \d)/);
  await press(`Edit version ${n}`);
};
const page = () => document.querySelector("main")!;
const shownQuestions = () => ["Alpha", "Beta", "Gamma", "Delta"].filter((label) => page().textContent!.includes(label));
const labels = (questions: Array<{ data: { label: string } }> | string | undefined) =>
  (typeof questions === "string" ? (JSON.parse(questions) as Q[]) : (questions ?? [])).map((x) => x.data.label);
const roomLabels = (id?: string) => labels(readRoom(room(id)) as Q[]);
const intents = () => posts.map((p) => p.intent);
const publishOff = () => named("Publish changes")!.getAttribute("aria-disabled") === "true";

afterEach(() => {
  posts.length = 0;
  forms.clear();
  resetRooms();
  delay = 0;
  failing = null;
  onOpen = null;
});

vi.setConfig({ testTimeout: 30_000 });

describe("leaving the builder", () => {
  it("saves the last edit to the form it was made on, not to the next page", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha] });
    const router = await mount();
    await addQuestion();
    await act(async () => void (await router.navigate("/other")));
    await wait(50);
    expect(document.body.textContent).toContain("Other page");
    expect(posts.map((p) => [p.intent, p.id, labels(p.questions).length])).toEqual([["save-draft", "f1", 2]]);
  });

  it("opens the next form on its own questions", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    store("f2", { versions: [[gamma]], draft: null });
    const router = await mount();
    await addQuestion();
    await act(async () => void (await router.navigate("/forms/edit/f2")));
    await wait(PAST_AUTOSAVE);
    expect(shownQuestions()).toEqual(["Gamma"]);
    expect(roomLabels("f2")).toEqual([]);
    expect(posts.map((p) => p.id)).toEqual(["f1"]);
  });
});

describe("results", () => {
  it("shows the version the address names after Back", async () => {
    store("f1", { versions: [[alpha], [alpha, beta]], draft: null });
    const router = await mount("/forms/edit/f1?tab=summary&version=1");
    await press("Questions");
    await chooseVersion(2);
    expect(shownQuestions()).toEqual(["Alpha", "Beta"]);
    await act(async () => void (await router.navigate(-1)));
    await wait(50);
    expect(page().textContent).toContain("Summary of version 1");
  });

  it("closes the builder for a link to the summary, and saves its last edit", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    const router = await mount();
    await addQuestion();
    await act(async () => void (await router.navigate("/forms/edit/f1?tab=summary")));
    await wait(50);
    expect(page().textContent).toContain("Summary of version 1");
    expect(posts.map((p) => [p.intent, labels(p.questions).length])).toEqual([["save-draft", 3]]);
  });

  it("still opens the builder from a results tab", async () => {
    store("f1", { versions: [[alpha]], draft: null });
    const router = await mount("/forms/edit/f1?tab=summary&version=1");
    await press(/^Version 1/);
    await press("New version");
    await wait(50);
    expect(router.state.location.search).toBe("");
    expect(page().textContent).toContain("Draft of version 2");
  });
});

describe("discarding a draft", () => {
  const discard = async () => {
    await press("More actions");
    await press("Discard changes");
    await press("Discard");
  };

  it("leaves no draft behind", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    await mount();
    await discard();
    await wait(PAST_AUTOSAVE);
    expect(intents()).toEqual(["discard-draft"]);
    expect(forms.get("f1")!.draft).toBeNull();
    expect(page().textContent).toContain("Version 1, published by Ada");
  });

  it("goes on saving edits when it was refused", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    failing = "discard-draft";
    await mount();
    await discard();
    failing = null;
    await addQuestion();
    await wait(PAST_AUTOSAVE);
    expect(forms.get("f1")!.draft).toHaveLength(3);
  });
});

describe("opening a version in the builder", () => {
  const twoVersions = () => {
    store("f1", { versions: [[alpha, gamma], [alpha, beta]], draft: null });
    fillRoom(room(), [alpha, beta]);
  };

  it("holds the version on screen, with the question that was pressed open", async () => {
    twoVersions();
    await mount();
    await chooseVersion(1);
    await press("Gamma");
    await wait(PAST_AUTOSAVE);
    expect(roomLabels()).toEqual(["Alpha", "Gamma"]);
    expect([...page().querySelectorAll("input")].some((i) => i.value === "Gamma")).toBe(true);
    expect(intents()).toEqual(["open-version"]);
  });

  it("removes a question from the version on screen, not from the latest", async () => {
    twoVersions();
    await mount();
    await chooseVersion(1);
    await press("Actions for Gamma");
    await press(/^(Remove|Delete)/);
    await wait(PAST_AUTOSAVE);
    expect(labels(forms.get("f1")!.draft!)).toEqual(["Alpha"]);
  });

  it("starts a new version from the latest after a look at an old one", async () => {
    twoVersions();
    await mount();
    await editVersion(1);
    await wait(50);
    expect(shownQuestions()).toEqual(["Alpha", "Gamma"]);
    await chooseVersion(2);
    await press(/^Version 2, published/);
    await press("New version");
    await wait(50);
    expect(shownQuestions()).toEqual(["Alpha", "Beta"]);
    expect(intents()).toEqual(["open-version", "open-version"]);
  });

  it("opens a draft someone else has started instead", async () => {
    twoVersions();
    onOpen = () => store("f1", { ...forms.get("f1")!, draft: [alpha, beta, q("q4", "Delta")] });
    await mount();
    await editVersion(1);
    await wait(PAST_AUTOSAVE);
    expect(shownQuestions()).toEqual(["Alpha", "Beta", "Delta"]);
    expect(intents()).toEqual(["open-version"]);
  });

  it("says so and stays put when the version can't be opened", async () => {
    twoVersions();
    failing = "open-version";
    await mount();
    await editVersion(1);
    await wait(50);
    expect(document.body.textContent).toContain("Couldn't open that version. Try again.");
    expect(page().textContent).toContain("Version 2, published by Ada");
  });

  it("publishes an old version again as it is", async () => {
    twoVersions();
    await mount();
    await editVersion(1);
    await wait(PAST_AUTOSAVE);
    expect(publishOff()).toBe(false);
    expect(intents()).toEqual(["open-version"]);
    await press("Publish changes");
    await wait(50);
    expect(forms.get("f1")!.versions.map((v) => labels(v))).toEqual([["Alpha", "Gamma"], ["Alpha", "Beta"], ["Alpha", "Gamma"]]);
  });

  it("has nothing to publish while the live version is unchanged", async () => {
    twoVersions();
    await mount();
    await editVersion(2);
    await wait(50);
    expect(publishOff()).toBe(true);
  });
});

describe("publishing from a version's page right after an edit", () => {
  it("publishes the edit", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    await mount();
    await addQuestion();
    delay = 150;
    await chooseVersion(1);
    await press("Publish changes");
    for (let i = 0; i < 40 && forms.get("f1")!.versions.length < 2; i++) await wait(50);
    expect(posts.map((p) => [p.intent, labels(p.questions).length])).toEqual([["save-draft", 3], ["save-version", 3]]);
  });

  it("doesn't publish when the edit couldn't be saved", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    failing = "save-draft";
    await mount();
    await addQuestion();
    await chooseVersion(1);
    await press("Publish changes");
    await wait(100);
    expect(intents()).not.toContain("save-version");
    expect(document.body.textContent).toContain("Couldn't save your last change.");
    failing = null;
    await press("Publish changes");
    await wait(100);
    expect(posts.map((p) => p.intent).at(-1)).toBe("save-version");
    expect(labels(posts.at(-1)!.questions)).toHaveLength(3);
  });
});

describe("editing before the shared draft has loaded", () => {
  it("adds questions after the saved ones", async () => {
    store("f1", { versions: [[alpha, beta]], draft: null });
    await mount();
    holdSync();
    await addQuestion();
    await addQuestion();
    await wait(PAST_AUTOSAVE);
    expect(intents()).toEqual(["open-version"]);
    await act(async () => releaseSync());
    await wait(PAST_AUTOSAVE);
    expect(roomLabels()).toEqual(["Alpha", "Beta", "", ""]);
    expect(labels(forms.get("f1")!.draft!)).toEqual(["Alpha", "Beta", "", ""]);
  });

  it("adds from a tile and removes only what was asked", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta, gamma] });
    holdSync();
    await mount();
    await press("Actions for Beta");
    await press(/^(Remove|Delete)/);
    const tile = [...document.querySelectorAll<HTMLElement>("aside button")].find((b) => b.textContent === "Short answer")!;
    await act(async () => tile.click());
    await act(async () => releaseSync());
    await wait(50);
    expect(roomLabels()).toEqual(["Alpha", "Gamma", ""]);
  });

  it("opens a question for editing once its text can be kept", async () => {
    store("f1", { versions: [[alpha]], draft: [alpha, beta] });
    holdSync();
    await mount();
    await press("Alpha");
    const box = () => [...page().querySelectorAll("input")].find((i) => i.value === "Alpha");
    expect(box()).toBeUndefined();
    await wait(1600);
    expect(page().textContent).toContain("Loading the latest draft");
    await act(async () => releaseSync());
    await wait(20);
    expect(page().textContent).not.toContain("Loading the latest draft");
    typeInto(box()!, "Email address");
    await wait(20);
    expect(roomLabels()).toEqual(["Email address", "Beta"]);
  });
});

describe("leaving form settings", () => {
  const change = async () => {
    await act(async () => document.querySelector<HTMLElement>("[aria-label^='Closes at']")!.click());
    await wait(20);
    await press("15");
  };

  it("asks before it drops a schedule that isn't saved", async () => {
    store("f1", { versions: [[alpha]], draft: null });
    const router = await mount("/forms/edit/f1?tab=settings");
    await change();
    const picked = document.querySelector("[aria-label^='Closes at']")!.textContent;
    await press("Questions");
    expect(router.state.location.search).toBe("?tab=settings");
    await press("Keep editing");
    expect(document.querySelector("[aria-label^='Closes at']")!.textContent).toBe(picked);
    expect(named("Save schedule")).toBeTruthy();
  });

  it("just leaves once the schedule is saved", async () => {
    store("f1", { versions: [[alpha]], draft: null });
    const router = await mount("/forms/edit/f1?tab=settings");
    await change();
    await press("Save schedule");
    await press("Questions");
    expect(intents()).toEqual(["update-form-window"]);
    expect(router.state.location.search).toBe("");
  });

  it("just leaves when nothing changed", async () => {
    store("f1", { versions: [[alpha]], draft: null });
    const router = await mount("/forms/edit/f1?tab=settings");
    await press("Questions");
    expect(router.state.location.search).toBe("");
  });
});
