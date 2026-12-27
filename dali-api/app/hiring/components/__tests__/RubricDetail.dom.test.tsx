// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoutesStub, Link } from "react-router";
import * as Y from "yjs";
import { renderDom } from "~/test-utils/render";

type Room = { name: string; document: Y.Doc; sync: () => void };
const rooms = vi.hoisted(() => ({ list: [] as Room[] }));
vi.mock("@hocuspocus/provider", () => ({
  HocuspocusProvider: class {
    name: string;
    document: Y.Doc;
    private onSynced: (() => void)[] = [];
    constructor(o: { name: string; document: Y.Doc }) {
      this.name = o.name;
      this.document = o.document;
      rooms.list.push(this);
    }
    on(event: string, f: () => void) {
      if (event === "synced") this.onSynced.push(f);
    }
    off() {}
    destroy() {}
    sync() {
      for (const f of this.onSynced) f();
    }
  },
}));
vi.mock("~/lib/db.server");
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

const { default: RubricPage } = await import("~/hiring/routes/rubrics.$id");
const { DialogProvider } = await import("~/components/ui/dialog");
const { ToastProvider } = await import("~/components/ui/toast");

const by = { id: "u", firstName: "Ada", lastName: "L", daliEmail: null };
const criterion = (label: string) => ({ key: label, label, maxScore: 5 });
const version = (id: string, versionNumber: number, ...labels: string[]) => ({
  id,
  versionNumber,
  createdAt: "2026-09-01T12:00:00Z",
  createdBy: by,
  criteria: labels.map(criterion),
});

let rubrics: Record<string, { id: string; name: string; versions: ReturnType<typeof version>[] }>;
let posts: { id: string; labels: string[] }[];
let el: HTMLElement;

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const button = (name: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(name) || b.getAttribute("aria-label") === name);
const press = async (name: string) => {
  await act(async () => button(name)!.click());
  await settle();
};
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const newLabel = () => el.querySelector<HTMLInputElement>('input[placeholder^="Label"]')!;
const drafting = () => el.querySelector<HTMLInputElement>("input[name=criteria]");
const draft = () => (JSON.parse(drafting()!.value) as { label: string }[]).map((c) => c.label);
const connect = async () => {
  await act(async () => rooms.list.at(-1)!.sync());
  await settle();
};

beforeEach(async () => {
  rooms.list.length = 0;
  posts = [];
  rubrics = {
    a: { id: "a", name: "Rubric A", versions: [version("a1", 1, "Craft", "Voice")] },
    b: { id: "b", name: "Rubric B", versions: [version("b1", 1, "Old"), version("b2", 2, "Rigor")] },
  };
  const Stub = createRoutesStub([
    {
      path: "/hiring/rubrics/:id",
      Component: () =>
        createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Link, { to: "/hiring/rubrics/b" }, "Open B"), createElement(RubricPage))),
      loader: ({ params }: { params: { id?: string } }) => ({ rubric: rubrics[params.id!], collabToken: "t" }),
      action: async ({ params, request }: { params: { id?: string }; request: Request }) => {
        const labels = JSON.parse(String((await request.formData()).get("criteria"))).map((c: { label: string }) => c.label);
        posts.push({ id: params.id!, labels });
        const rubric = rubrics[params.id!];
        rubrics[params.id!] = { ...rubric, versions: [...rubric.versions, version("saved", rubric.versions.length + 1, ...labels)] };
        return null;
      },
    },
  ] as never);
  el = renderDom(createElement(Stub, { initialEntries: ["/hiring/rubrics/a"] })).container;
  await settle();
});

describe("going from one rubric to another", () => {
  it("shows the second one's latest version and drafts from its own criteria", async () => {
    await press("New version");
    await connect();
    await act(async () => [...el.querySelectorAll("a")].find((a) => a.textContent === "Open B")!.click());
    await settle();
    expect(drafting()).toBeNull();
    expect(el.textContent).toContain("Rigor");
    expect(el.textContent).not.toContain("Craft");
    await press("New version");
    await connect();
    expect(draft()).toEqual(["Rigor"]);
  });
});

describe("saving a version", () => {
  it("closes the draft and shows the version it saved", async () => {
    await press("New version");
    await connect();
    await press("Save version");
    expect(posts).toEqual([{ id: "a", labels: ["Craft", "Voice"] }]);
    expect(drafting()).toBeNull();
    expect(el.textContent).not.toContain("Not saved yet");
    expect(el.querySelector('button[aria-current="true"]')?.textContent).toContain("Version 2");
    expect(rubrics.a.versions).toHaveLength(2);
  });

  it("includes the criterion still open for editing", async () => {
    await press("New version");
    await connect();
    await press("Edit criterion");
    const label = [...el.querySelectorAll<HTMLInputElement>("input[type=text]")].find((i) => i.value === "Craft")!;
    await type(label, "Craftsmanship");
    await press("Save version");
    expect(posts[0].labels).toEqual(["Craftsmanship", "Voice"]);
  });
});

describe("while the draft loads", () => {
  it("shows the criteria but lets nothing be changed or saved", async () => {
    await press("New version");
    expect(draft()).toEqual(["Craft", "Voice"]);
    expect(button("Edit criterion")).toBeUndefined();
    expect(button("Remove criterion")).toBeUndefined();
    await type(newLabel(), "Care");
    await press("Add criterion");
    await press("Save version");
    expect(posts).toEqual([]);
    await connect();
    expect(draft()).toEqual(["Craft", "Voice"]);
    await press("Add criterion");
    expect(draft()).toEqual(["Craft", "Voice", "Care"]);
  });

  it("edits one criterion in place in a draft other people have open", async () => {
    await press("New version");
    const room = rooms.list.at(-1)!;
    const list = room.document.getArray<Y.Map<unknown>>("items");
    room.document.transact(() => {
      for (const c of ["Craft", "Voice"].map(criterion)) list.push([new Y.Map(Object.entries(c))]);
    }, "remote");
    await connect();
    const second = list.get(1);
    await press("Edit criterion");
    await press("Done");
    expect(draft()).toEqual(["Craft", "Voice"]);
    expect(list.get(1)).toBe(second);
  });
});
