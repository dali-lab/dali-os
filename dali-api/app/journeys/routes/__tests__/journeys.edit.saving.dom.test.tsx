// @vitest-environment jsdom
import React, { Activity, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, data, useNavigate, useRouteError } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/journeys/lib/journeys.server", () => ({}));
vi.mock("~/journeys/components/AccessDialog", () => ({ AccessDialog: () => null }));
vi.mock("~/journeys/components/graph/EditorGraph", () => ({ EditorGraph: () => null, parseEdgeId: () => null }));
vi.mock("~/journeys/components/editor/ModuleEditorPanel", () => ({ ModuleEditorPanel: () => null }));

import JourneyEditorRoute, { clientAction, shouldRevalidate } from "../journeys.$domain.$journeyId.edit";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { mod } from "~/journeys/lib/__tests__/fixtures";
import { mergeJourney } from "~/journeys/lib/journey-merge";
import type { JourneyContent, LessonPage } from "~/journeys/lib/types";

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

const page = {
  id: "a-p1",
  title: "Page",
  content: [{ id: "b", type: "paragraph", props: {}, content: [{ type: "text", text: "Hi", styles: {} }], children: [] }],
} as unknown as LessonPage;
const DRAFT: JourneyContent = { title: "Old name", description: "d", modules: [mod("a", [], { pages: [page], summary: "s" })] };

type Body = { intent: string; version: string; draft: JourneyContent; base?: JourneyContent };
type Answer = Awaited<ReturnType<typeof clientAction>>;
let host: HTMLElement;
let root: Root;
let sent: Body[];
let server: { n: number; draft: JourneyContent; published: JourneyContent | null };
let menu: PageMenuItem[] = [];
let leaveTo: (path: string) => void;
let setTab: (mode: "visible" | "hidden") => void;
let delay = 0;
let fail: (() => unknown) | null = null;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function tick(ms: number, fn?: () => unknown) {
  await act(async () => {
    await fn?.();
  });
  for (let t = 0; t < ms; t += 20) await act(async () => void (await wait(20)));
}

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  menu = usePageMenu().items.filter(Boolean) as PageMenuItem[];
  leaveTo = useNavigate();
  return (
    <>
      <div id="status" ref={statusRef} />
      <div id="actions" ref={actionsRef} />
    </>
  );
}
function KeptTab({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<"visible" | "hidden">("visible");
  setTab = setMode;
  return <Activity mode={mode}>{children}</Activity>;
}
function ErrorPage() {
  return <p>ERROR PAGE {String(useRouteError())}</p>;
}
const shell = (Page: React.ComponentType<Record<string, unknown>>) =>
  ((props: Record<string, unknown>) => (
    <ToastProvider>
      <DialogProvider>
        <PageBarSlotProvider>
          <Bar />
          <KeptTab>
            <Page {...props} />
          </KeptTab>
        </PageBarSlotProvider>
      </DialogProvider>
    </ToastProvider>
  )) as never;

const version = () => `v${server.n}`;
// Commits at once and answers after `delay`, as a slow connection to the real action would.
async function serve(body: Body): Promise<Record<string, unknown>> {
  sent.push(body);
  if (fail) return fail() as Record<string, unknown>;
  let res: Record<string, unknown>;
  if (body.intent === "unpublish") res = { ok: false, status: 400, error: "This journey isn't published." };
  else if (body.version === version()) {
    server.draft = body.draft;
    server.n++;
    if (body.intent === "publish") server.published = body.draft;
    res = { ok: true, intent: body.intent, version: version(), offered: 3 };
  } else if (body.intent === "publish" || !body.base) {
    res = { ok: false, status: 409, error: "Someone else changed this journey. Reload to get their changes." };
  } else {
    const { merged, conflicts } = mergeJourney(body.base, body.draft, server.draft);
    if (conflicts.length) res = { ok: false, status: 409, error: "overlap", conflict: { theirs: server.draft, merged, conflicts, version: version() } };
    else {
      server.draft = merged;
      server.n++;
      res = { ok: true, intent: "save", version: version(), merged };
    }
  }
  await wait(delay);
  return res;
}

async function open(layout: "map" | "list" = "list") {
  const Stub = createRoutesStub([
    {
      path: "/edit",
      Component: shell(JourneyEditorRoute as unknown as React.ComponentType<Record<string, unknown>>),
      HydrateFallback: () => null,
      shouldRevalidate,
      loader: async () => {
        await wait(20);
        return {
          domain: { slug: "eng", name: "Engineering" },
          editor: {
            role: "owner",
            draft: { id: "j1", ...server.draft },
            published: server.published && { id: "j1", ...server.published },
            version: version(),
            everPublished: true,
            learners: 0,
            staleDecks: [],
          },
        };
      },
      action: async ({ request }) => {
        const body = (await request.json()) as Body;
        return clientAction({ serverAction: () => serve(body) as never });
      },
      ErrorBoundary: ErrorPage,
    },
    { path: "/other", Component: shell(() => <p>OTHER PAGE</p>), ErrorBoundary: ErrorPage },
  ]);
  await tick(250, () => root.render(<Stub initialEntries={[`/edit?layout=${layout}`]} />));
}

const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent === name)!;
const dialogEl = () => document.querySelector<HTMLElement>("[role=dialog]")!;
const title = () => host.querySelector<HTMLInputElement>("h1 input")!;
async function rename(to: string) {
  await tick(0, () => {
    title().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title(), to);
    title().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await tick(0, () => title().blur());
}
async function publish(ms: number) {
  await tick(0, () => button("Publish changes").click());
  await tick(ms, () => button("Publish changes", dialogEl()).click());
}
const requests = () => sent.map((s) => `${s.intent}@${s.version}:${s.draft.title}`);
const status = () => host.querySelector("#status")!.textContent;
const count = (text: string) => document.body.textContent!.split(text).length - 1;

beforeEach(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  sent = [];
  delay = 0;
  fail = null;
  server = { n: 1, draft: DRAFT, published: { ...DRAFT, title: "Live" } };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("saving a journey draft", () => {
  it("keeps the editor and the edit when the connection drops, and Try again on the page sends it", async () => {
    await open();
    fail = () => {
      throw new TypeError("Failed to fetch");
    };
    await rename("Kept");
    await tick(1000);
    expect(host.textContent).not.toContain("ERROR PAGE");
    expect(title().value).toBe("Kept");
    expect(status()).toContain("Not saved");
    expect(host.textContent).toContain("Your changes didn't save. Check your connection and try again.");
    fail = null;
    const onPage = [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again" && !b.closest("#status, #actions"))!;
    await tick(200, () => onPage.click());
    expect(server.draft.title).toBe("Kept");
    expect(status()).toContain("Saved");
  });

  it("starts again from the other person's draft after Reload", async () => {
    await open();
    server.draft = { ...DRAFT, title: "Theirs" };
    server.n = 5;
    await publish(200);
    expect(count("Someone else changed this journey")).toBe(1);
    // act would commit the reloaded data together with the restart and hide the bug.
    actGlobal.IS_REACT_ACT_ENVIRONMENT = false;
    button("Reload").click();
    await wait(400);
    expect(title().value).toBe("Theirs");
    actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
    await rename("Mine");
    await tick(1000);
    expect(requests()).toContain("save@v5:Mine");
  });

  it("waits for a save in flight before publishing", async () => {
    await open();
    delay = 300;
    await rename("New");
    await tick(850);
    await publish(900);
    expect(requests()).toEqual(["save@v1:New", "publish@v2:New"]);
    expect(host.textContent).not.toContain("Someone else");
    expect(count("Published. 3")).toBe(1);
  });

  it("doesn't publish when the save it waited for failed", async () => {
    await open();
    let drop: () => void;
    const dropped = new Promise<never>((_, reject) => {
      drop = () => reject(new TypeError("Failed to fetch"));
    });
    fail = () => dropped;
    await rename("New");
    await tick(850);
    await publish(0);
    await tick(300, () => drop());
    expect(requests()).toEqual(["save@v1:New"]);
    expect(status()).toContain("Not saved");
  });

  it("saves an edit made just before leaving", async () => {
    await open();
    await rename("Quick");
    await tick(400, () => leaveTo("/other"));
    expect(requests()).toEqual(["save@v1:Quick"]);
    expect(host.textContent).toContain("OTHER PAGE");
  });

  it("keeps the newer edit when leaving while an older save is in flight", async () => {
    await open();
    delay = 300;
    await rename("First");
    await tick(850);
    await rename("Second");
    await tick(600, () => leaveTo("/other"));
    expect(server.draft.title).toBe("Second");
  });

  it("saves when its kept tab is hidden, and the next edit doesn't conflict with itself", async () => {
    await open();
    delay = 50;
    await rename("Hid");
    await tick(300, () => setTab("hidden"));
    expect(server.draft.title).toBe("Hid");
    await tick(300, () => setTab("visible"));
    expect(status()).toContain("Saved");
    await rename("Hid more");
    await tick(1100);
    expect(server.draft.title).toBe("Hid more");
    expect(host.textContent).not.toContain("Someone else");
    expect(count("Merged in changes")).toBe(0);
  });

  it("settles on Saved when its kept tab was hidden during a save", async () => {
    await open();
    delay = 300;
    await rename("Mid");
    await tick(850);
    await tick(600, () => setTab("hidden"));
    await tick(700, () => setTab("visible"));
    expect(status()).toContain("Saved");
    expect(status()).not.toContain("Saving");
  });
});

describe("journey editor messages", () => {
  it("says Published once, even when its kept tab is shown again", async () => {
    await open();
    await publish(200);
    expect(count("Published. 3")).toBe(1);
    await tick(0, () => setTab("hidden"));
    await tick(100, () => setTab("visible"));
    expect(count("Published. 3")).toBe(1);
  });

  it("says why an unpublish was refused once, not after every save", async () => {
    await open();
    await tick(0, () => void (menu.find((i) => i.key === "unpublish") as { onSelect: () => void }).onSelect());
    await tick(100, () => button("Unpublish").click());
    await rename("X");
    await tick(1000);
    await rename("Y");
    await tick(1000);
    expect(count("This journey isn't published.")).toBe(1);
  });
});

describe("list layout", () => {
  it("adds modules without chaining them", async () => {
    await open("list");
    await tick(0, () => button("Add module").click());
    await tick(1000, () => button("Add module").click());
    expect(server.draft.modules.slice(1).map((m) => m.dependsOn)).toEqual([[], []]);
  });

  it("opens, scrolls to and focuses the module behind an issue in the publish dialog, every time", async () => {
    server.draft = { ...DRAFT, modules: [...DRAFT.modules, mod("z", [], { pages: [] })] };
    await open("list");
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    for (const times of [1, 2]) {
      await tick(0, () => document.querySelector<HTMLElement>("[aria-label='Collapse Module z']")!.click());
      await tick(0, () => button("Publish changes").click());
      await tick(50, () => button("Module z needs at least one page.", dialogEl()).click());
      expect(dialogEl()).toBeNull();
      expect(document.querySelector("[aria-label='Collapse Module z']")).not.toBeNull();
      expect((document.activeElement as HTMLInputElement).value).toBe("Module z");
      expect(scrolled).toEqual(Array(times).fill(document.activeElement));
    }
  });
});

describe("clientAction", () => {
  const run = (serverAction: () => Promise<unknown>) => clientAction({ serverAction: serverAction as never }) as Promise<Answer>;

  it("keeps a refusal's status, so refused saves don't reload the page", async () => {
    const refusal = { ok: false, status: 409, error: "Someone else changed it." };
    expect(await run(async () => refusal)).toEqual(data(refusal, { status: 409 }));
  });

  it("passes a success and a redirect through", async () => {
    const ok = { ok: true, intent: "save" };
    expect(await run(async () => ok)).toBe(ok);
    const redirect = new Response(null, { status: 302 });
    await expect(run(() => Promise.reject(redirect))).rejects.toBe(redirect);
  });
});
