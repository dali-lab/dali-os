// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoutesStub, Link, Outlet } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
const para = (text: string) => [{ type: "paragraph", content: [{ type: "text", text, styles: {} }] }];
vi.mock("~/components/doc", async () => {
  const { createElement, useEffect } = await import("react");
  type Props = {
    editable?: boolean;
    initialContent: unknown;
    onChange?: (body: unknown) => void;
    onEditorReady?: (editor: { document: unknown }) => void;
  };
  return {
    DocEditor: ({ editable, initialContent, onChange, onEditorReady }: Props) => {
      const normalized = (body: unknown) => (body as object[]).map((block, i) => ({ id: String(i), ...block }));
      useEffect(() => onEditorReady?.({ document: normalized(initialContent) }), []);
      if (editable === false) return createElement("p", null, JSON.stringify(initialContent));
      return createElement(
        "div",
        null,
        createElement("button", { type: "button", onClick: () => onChange?.(normalized(para("Typed"))) }, "type"),
        createElement("button", { type: "button", onClick: () => onChange?.(normalized(initialContent)) }, "settle"),
      );
    },
  };
});

const { default: AgreementPage } = await import("~/hiring/routes/confidentiality-agreements.$id");
const { DialogProvider } = await import("~/components/ui/dialog");
const { ToastProvider } = await import("~/components/ui/toast");
const { LeaveGuard } = await import("~/components/leave-guard");

const agreement = (id: string) => ({
  id,
  name: `Agreement ${id}`,
  versions: [{ id: `${id}1`, versionNumber: 1, createdAt: "2026-09-01T12:00:00Z", createdBy: null, body: para(`Saved ${id}`) }],
});
let posts: { id: string; body: string }[];
let el: HTMLElement;

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const press = async (name: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("button, a")].find((b) => b.textContent?.trim().startsWith(name));
  await act(async () => found!.click());
  await settle();
};
const asked = () => document.querySelector("[role=dialog],[role=alertdialog]") !== null;
const draft = () => el.querySelector<HTMLInputElement>("input[name=body]")?.value;

beforeEach(async () => {
  posts = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(
          ToastProvider,
          null,
          createElement(
            DialogProvider,
            null,
            createElement(LeaveGuard),
            createElement(Link, { to: "/hiring/confidentiality-agreements/B" }, "Open B"),
            createElement(Outlet),
          ),
        ),
      children: [
        {
          path: "hiring/confidentiality-agreements/:id",
          Component: AgreementPage,
          loader: ({ params }: { params: { id?: string } }) => ({ agreement: agreement(params.id!), canEdit: true }),
          action: async ({ params, request }: { params: { id?: string }; request: Request }) => {
            posts.push({ id: params.id!, body: String((await request.formData()).get("body")) });
            return null;
          },
        },
      ],
    },
  ] as never);
  el = renderDom(createElement(Stub, { initialEntries: ["/hiring/confidentiality-agreements/A"] })).container;
  await settle();
  await press("New version");
});

describe("leaving an agreement draft", () => {
  it("asks before another agreement opens, and starts that one without a draft", async () => {
    await press("type");
    await press("Open B");
    expect(asked()).toBe(true);
    expect(draft()).toContain("Typed");
    await press("Discard");
    expect(el.textContent).toContain("Saved B");
    expect(draft()).toBeUndefined();
    expect(posts).toEqual([]);
  });

  it("does not ask about a draft nobody changed", async () => {
    await press("settle");
    await press("Open B");
    expect(asked()).toBe(false);
    expect(el.textContent).toContain("Saved B");
    expect(draft()).toBeUndefined();
  });

  it("does not ask when the draft is saved", async () => {
    await press("type");
    await press("Save version");
    expect(asked()).toBe(false);
    expect(posts).toEqual([{ id: "A", body: expect.stringContaining("Typed") }]);
    expect(draft()).toBeUndefined();
  });
});

describe.each(["Cancel", "Version 1"])("closing the draft with %s", (way) => {
  it("asks first when it was changed, and keeps the text if told to", async () => {
    await press("type");
    await press(way);
    expect(asked()).toBe(true);
    await press("Keep editing");
    expect(draft()).toContain("Typed");
    await press(way);
    await press("Discard");
    expect(draft()).toBeUndefined();
  });

  it("closes an untouched draft at once", async () => {
    await press(way);
    expect(asked()).toBe(false);
    expect(draft()).toBeUndefined();
  });
});
