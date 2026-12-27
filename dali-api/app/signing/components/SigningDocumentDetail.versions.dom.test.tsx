// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect, type ComponentProps } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { DocEditor } from "~/components/doc";
import { renderDom } from "~/test-utils/render";

type EditorProps = ComponentProps<typeof DocEditor>;
const draft = vi.hoisted(() => ({ props: null as unknown, replaced: [] as unknown[] }));
vi.mock("~/components/doc", () => ({
  DocEditor: (props: EditorProps) => {
    const { collab, onEditorReady, initialContent } = props;
    if (collab) draft.props = props;
    useEffect(() => {
      if (!collab) return;
      onEditorReady?.({ document: ["draft"], replaceBlocks: (_old: unknown, next: unknown) => draft.replaced.push(next) } as never);
      return () => void (draft.props = null);
    }, []);
    return <div data-testid={collab ? "draft" : "reader"}>{collab ? "" : JSON.stringify(initialContent)}</div>;
  },
}));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/ui/dialog", () => ({
  useDialog: () => ({ confirm: vi.fn(async () => true), prompt: vi.fn() }),
  useConfirmSubmit: () => () => () => {},
}));
vi.mock("~/signing/routes/core.agreements.$id", () => ({}));

import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import { SigningDocumentDetail } from "./SigningDocumentDetail";

type Version = { id: string; versionNumber: number; publishedAt: string | null; createdAt: string; createdBy: null; body: string[] };
const version = (n: number, publishedAt: string | null = "2026-01-02T00:00:00Z"): Version => ({
  id: `v${n}`, versionNumber: n, publishedAt, createdAt: "2026-01-01T00:00:00Z", createdBy: null, body: [`Text of v${n}`],
});
let versions: Version[];
let refuse: string | null;

async function act_(request: Request) {
  const post = Object.fromEntries(await request.formData()) as Record<string, string>;
  if (refuse) return { error: refuse };
  if (post.intent === "delete-version") versions = versions.filter((v) => v.id !== post.versionId);
  if (post.intent === "save-version") {
    if (versions[0] && !versions[0].publishedAt) versions = [{ ...versions[0], body: ["Saved again"] }, ...versions.slice(1)];
    else versions = [version(versions.length + 1, null), ...versions];
  }
  return null;
}

const Bar = () => <div id="bar" ref={usePageBarTargetSetters().actionsRef} />;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));

async function mount(initial: Version[]) {
  versions = initial;
  const router = createMemoryRouter(
    [
      {
        path: "/a",
        loader: () => ({
          document: { id: "d1", name: "Mentor agreement", slug: "mentor", kind: "General", gateScope: "None", audience: "Manual", cadence: "Once", requiresMenteeCountersign: false, archivedAt: null, versions, bindings: [] },
          rosters: {}, variablePreview: {}, currentTermCode: null, activateScopeKey: "app", lockedVersionIds: [], pendingRecipients: [],
          collabToken: "token", collabRoomName: "signing:d1:draft", collabUserName: "Ada", currentUserId: "u1",
        }),
        action: ({ request }) => act_(request),
        element: <PageBarSlotProvider><Bar /><OverflowMenu /><SigningDocumentDetail /></PageBarSlotProvider>,
      },
    ],
    { initialEntries: ["/a"] },
  );
  renderDom(<RouterProvider router={router} />);
  await settle();
}

const button = (name: RegExp) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => name.test(b.textContent?.trim() ?? ""));
const press = async (name: RegExp) => {
  const el = button(name);
  if (!el) throw new Error(`No button ${name}`);
  await act(async () => el.click());
  await settle();
};
const shown = () => [...document.querySelectorAll("h2")].map((h) => h.textContent ?? "").find((t) => /^Version \d/.test(t)) ?? null;
const reader = () => document.querySelector("[data-testid=reader]")?.textContent;
const draftOpen = () => document.querySelector("[data-testid=draft]") !== null;
const loadDraft = () => act(async () => (draft.props as EditorProps).onSyncStateChange!("saved"));

beforeEach(() => {
  draft.props = null;
  draft.replaced = [];
  refuse = null;
});

describe("the version on screen", () => {
  it("is the first one once it's saved", async () => {
    await mount([]);
    await press(/^New version$/);
    await press(/^Save version$/);
    expect(shown()).toBe("Version 1");
    expect(document.body.textContent).not.toContain("No versions yet");
  });

  it("is the new one after a new version is saved", async () => {
    await mount([version(1)]);
    await press(/^New version$/);
    await press(/^Save version$/);
    expect(shown()).toBe("Version 2");
    expect(button(/^Publish$/)).toBeTruthy();
  });

  it("is the draft after it's saved again while an older version was selected", async () => {
    await mount([version(2, null), version(1)]);
    await press(/^v1/);
    expect(shown()).toBe("Version 1");
    await press(/^Edit draft$/);
    await press(/^Save draft$/);
    expect(shown()).toBe("Version 2");
    expect(reader()).toContain("Saved again");
  });

  it("is the newest one left after the draft is deleted", async () => {
    await mount([version(2, null), version(1)]);
    await press(/^Delete$/);
    expect(shown()).toBe("Version 1");
  });

  it("comes with the reason when a save is refused", async () => {
    await mount([version(1)]);
    refuse = "Add a signature field first.";
    await press(/^New version$/);
    await press(/^Save version$/);
    expect(document.body.textContent).toContain("Add a signature field first.");
  });
});

describe("restoring a version", () => {
  it("opens the draft and replaces its text once the shared draft has loaded", async () => {
    await mount([version(2), version(1)]);
    await press(/^Restore$/);
    expect(draftOpen()).toBe(true);
    expect(draft.replaced).toEqual([]);
    await loadDraft();
    expect(draft.replaced).toEqual([["Text of v1"]]);
    await loadDraft();
    expect(draft.replaced).toHaveLength(1);
  });

  it("replaces the text at once in a draft that's already open", async () => {
    await mount([version(2), version(1)]);
    await press(/^New version$/);
    await loadDraft();
    expect(draft.replaced).toEqual([]);
    await press(/^Restore$/);
    expect(draft.replaced).toEqual([["Text of v2"]]);
  });

  it("works after a draft was opened and cancelled", async () => {
    await mount([version(2), version(1)]);
    await press(/^New version$/);
    await loadDraft();
    await press(/^Cancel$/);
    await press(/^Restore$/);
    expect(draft.replaced).toEqual([]);
    await loadDraft();
    expect(draft.replaced).toEqual([["Text of v1"]]);
  });

  it("is dropped by Cancel", async () => {
    await mount([version(2), version(1)]);
    await press(/^Restore$/);
    await press(/^Cancel$/);
    await press(/^New version$/);
    await loadDraft();
    expect(draft.replaced).toEqual([]);
  });
});
